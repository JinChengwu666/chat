// ============================================================
// 大廳聊天室：member-auth Edge Function（免費方案即可）
// 用法：Supabase 後台左側「Edge Functions」→
//   Deploy a new function → Via Editor → 名稱填 member-auth →
//   把編輯器裡的範例全選刪掉、貼上整份 → Deploy。
// 部署後到該函數的 Details / Settings 把「Verify JWT」關閉
// （登入／申請時使用者還沒有通行證，這支函數自己驗身分證；
//  不關的話所有登入都會被擋在門外）。
//
// 它做什麼：
//   登入：驗證身分證（英文＋4 個數字，含失敗鎖定）→
//         確保對應的 Supabase Auth 帳號存在並綁定核准 →
//         回傳 Auth session（通行證）給前端。
//   申請：先驗通關密語（連續猜錯 10 次鎖 10 分鐘）→
//         建立身分證 → 同上綁定核准 → 回傳 session。
// 前端拿到 session 後，聊天紀錄與私有即時頻道只放行
// 已核准會員；沒登入的人拿公開金鑰什麼都讀不到。
//
// 安全設計：
//   * Auth 帳號的信箱是合成的（member-a@example.com），
//     不寄信、不用真實信箱；公開註冊在後台關閉，
//     帳號只能由這支函數建立。
//   * Auth 密碼不是 4 個數字本身，而是用專案 secret key
//     做 HMAC 衍生：外人就算知道英文、猜中數字，
//     也無法繞過這支函數直接登入 Auth（他算不出密碼）。
//     4 個數字的猜測一律經過這裡，失敗鎖定才擋得住。
//   * secret key 只從 Edge Function 的預設環境變數讀，
//     不寫在程式裡、不要貼到任何地方給任何人。
// ============================================================

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// 新版金鑰（publishable / secret）放在 JSON 字典環境變數，
// 舊版（anon / service_role）是單一字串，兩種都支援。
function keyFromEnv(dictName: string, legacyName: string): string {
  try {
    const dict = JSON.parse(Deno.env.get(dictName) ?? "{}");
    if (dict && typeof dict.default === "string" && dict.default) {
      return dict.default;
    }
  } catch (_) { /* 落到舊版變數 */ }
  return Deno.env.get(legacyName) ?? "";
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET_KEY = keyFromEnv(
  "SUPABASE_SECRET_KEYS",
  "SUPABASE_SERVICE_ROLE_KEY",
);
const PUBLISHABLE_KEY = keyFromEnv(
  "SUPABASE_PUBLISHABLE_KEYS",
  "SUPABASE_ANON_KEY",
);

const admin = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const emailFor = (letter: string) =>
  `member-${letter.toLowerCase()}@example.com`;

// Auth 密碼 = HMAC(secret key, 英文+數字)。secret 不外流，
// 外人無法自己算出密碼繞過這支函數的失敗鎖定。
async function derivedPassword(
  letter: string,
  pin: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`lobby-member:v1:${letter}:${pin}`),
  );
  const hex = [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `Lb!${hex}`;
}

async function findAuthUser(email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    const hit = data.users.find(
      (u) => (u.email ?? "").toLowerCase() === email,
    );
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

// 確保這張身分證對應的 Auth 帳號存在、密碼正確，並回傳 uid。
// boundUid 是 members.auth_uid 目前綁定的值（可能為 null）。
async function ensureAuthUser(
  letter: string,
  pin: string,
  boundUid: string | null,
): Promise<string> {
  const email = emailFor(letter);
  const password = await derivedPassword(letter, pin);
  const existing = await findAuthUser(email);

  if (existing && boundUid && existing.id === boundUid) {
    // 已綁定的帳號：同步密碼（管理員重設數字、或金鑰輪替後自癒）
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
      app_metadata: { lobby_letter: letter },
    });
    if (error) throw error;
    return existing.id;
  }

  if (existing) {
    // 信箱被占用但沒綁在這張身分證上（可能是有人搶先 signUp
    // 占位、或舊的殘留帳號）：刪掉重建，讓對方手上的
    // session 一併失效，再綁定新的 uid。
    const { error } = await admin.auth.admin.deleteUser(existing.id);
    if (error) throw error;
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { lobby_letter: letter },
    user_metadata: {},
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  return data.user.id;
}

// 綁定 + 核准後登入，回傳給前端的完整結果
async function bindAndSignIn(
  letter: string,
  pin: string,
  profile: Record<string, unknown>,
) {
  const { data: row, error: rowErr } = await admin
    .from("members")
    .select("auth_uid")
    .eq("letter", letter)
    .single();
  if (rowErr) throw rowErr;

  const uid = await ensureAuthUser(letter, pin, row?.auth_uid ?? null);

  const { error: bindErr } = await admin
    .from("members")
    .update({ auth_uid: uid, approved: true })
    .eq("letter", letter);
  if (bindErr) throw bindErr;

  const { data: signIn, error: signErr } =
    await pub.auth.signInWithPassword({
      email: emailFor(letter),
      password: await derivedPassword(letter, pin),
    });
  if (signErr || !signIn.session) {
    throw signErr ?? new Error("signIn failed");
  }

  return {
    ok: true,
    ...profile,
    letter,
    session: {
      access_token: signIn.session.access_token,
      refresh_token: signIn.session.refresh_token,
      expires_at: signIn.session.expires_at,
      expires_in: signIn.session.expires_in,
      token_type: signIn.session.token_type,
    },
  };
}

// 通關密語猜錯計數（申請用）：連續 10 次鎖 10 分鐘
async function guardState() {
  const { data } = await admin
    .from("auth_guard")
    .select("fail_count, locked_until")
    .eq("id", 1)
    .single();
  return data ?? { fail_count: 0, locked_until: null };
}

async function guardFail() {
  const g = await guardState();
  const fails = (g.fail_count ?? 0) + 1;
  if (fails >= 10) {
    await admin.from("auth_guard").update({
      fail_count: 0,
      locked_until: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    }).eq("id", 1);
  } else {
    await admin.from("auth_guard")
      .update({ fail_count: fails }).eq("id", 1);
  }
}

async function guardReset() {
  await admin.from("auth_guard")
    .update({ fail_count: 0, locked_until: null }).eq("id", 1);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  if (!SUPABASE_URL || !SECRET_KEY || !PUBLISHABLE_KEY) {
    return json({ ok: false, error: "server_not_configured" }, 500);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch (_) {
    return json({ ok: false, error: "invalid" }, 400);
  }

  const action = String(body.action ?? "");
  const letter = String(body.letter ?? "").toUpperCase();
  const pin = String(body.pin ?? "");
  if (!/^[A-Z]$/.test(letter) || !/^[0-9]{4}$/.test(pin)) {
    return json({ ok: false, error: "invalid" });
  }

  try {
    if (action === "login") {
      // 沿用既有 RPC：bcrypt 驗證 + 連續失敗 5 次鎖 10 分鐘
      const { data: r, error } = await admin.rpc("login_member", {
        p_letter: letter,
        p_pin: pin,
      });
      if (error) throw error;
      if (!r?.ok) return json(r ?? { ok: false, error: "bad_pin" });
      const { ok: _ok, ...profile } = r;
      return json(await bindAndSignIn(letter, pin, profile));
    }

    if (action === "register") {
      const nickname = String(body.nickname ?? "").trim();
      const passphrase = String(body.passphrase ?? "");
      if (
        nickname.length < 1 || nickname.length > 12 ||
        passphrase.length < 1 || passphrase.length > 64
      ) {
        return json({ ok: false, error: "invalid" });
      }

      const g = await guardState();
      if (g.locked_until && new Date(g.locked_until) > new Date()) {
        const mins = Math.max(
          1,
          Math.ceil(
            (new Date(g.locked_until).getTime() - Date.now()) / 60000,
          ),
        );
        return json({
          ok: false,
          error: "register_locked",
          retry_minutes: mins,
        });
      }

      // 沿用既有 RPC：後端驗通關密語雜湊 + 英文唯一
      const { data: r, error } = await admin.rpc("register_member", {
        p_letter: letter,
        p_pin: pin,
        p_nickname: nickname,
        p_passphrase: passphrase,
      });
      if (error) throw error;
      if (!r?.ok) {
        if (r?.error === "bad_passphrase") await guardFail();
        return json(r ?? { ok: false, error: "invalid" });
      }
      await guardReset();

      try {
        const { ok: _ok, ...profile } = r;
        return json(
          await bindAndSignIn(letter, pin, { ...profile, nickname }),
        );
      } catch (_) {
        // 身分證已建立但通行證沒發成：請使用者改用登入，
        // 登入流程會把綁定補完，不會遺失這張身分證。
        return json({ ok: false, error: "auth_setup_failed" });
      }
    }

    return json({ ok: false, error: "invalid" }, 400);
  } catch (e) {
    console.error("member-auth failed:", (e as Error)?.message ?? e);
    return json({ ok: false, error: "server_error" }, 500);
  }
});
