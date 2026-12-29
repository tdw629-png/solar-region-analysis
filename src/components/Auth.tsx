"use client";
import type { User } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** undefined: 확인 중, null: 로그인 안 됨 */
export function useUser() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((_, s) => setUser((u) => (u?.id === s?.user.id && u ? u : s?.user ?? null)));
    return () => data.subscription.unsubscribe();
  }, []);
  return user;
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: "이메일이나 비밀번호가 맞지 않습니다.",
  email_not_confirmed: "가입 확인 메일의 링크를 먼저 눌러 주세요.",
  user_already_exists: "이미 가입된 이메일입니다. 로그인해 주세요.",
  weak_password: "비밀번호가 너무 약합니다. 더 길게 만들어 주세요.",
  over_email_send_rate_limit: "확인 메일을 너무 자주 보냈습니다. 한 시간 뒤 다시 시도해 주세요.",
  email_address_not_authorized: "이 주소로는 아직 확인 메일을 보낼 수 없습니다. 관리자에게 문의해 주세요.",
};

export function SignIn({ why, allowSignUp = true }: { why: string; allowSignUp?: boolean }) {
  const [email, setEmail] = useState(""), [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function submit(signUp: boolean) {
    setBusy(true); setMsg(null);
    const { data, error } = signUp
      ? await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.href.split(/[?#]/)[0] } })
      : await supabase.auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (error) setMsg({ ok: false, text: MESSAGES[error.code ?? ""] ?? "처리하지 못했습니다. 잠시 후 다시 시도해 주세요." });
    else if (signUp && !data.session) setMsg({ ok: true, text: "확인 메일을 보냈습니다. 메일의 링크를 누르면 가입이 끝납니다." });
  }
  return (
    <form className="card" style={{ maxWidth: 420, display: "grid", gap: 12 }} onSubmit={(e) => { e.preventDefault(); submit(false); }}>
      <p>{why}</p>
      <label className="field">이메일<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="field">비밀번호 (8자 이상)<input type="password" required minLength={8} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <div className="row">
        <button className="primary" disabled={busy}>로그인</button>
        {allowSignUp && <button type="button" disabled={busy} onClick={(e) => { if (e.currentTarget.form!.reportValidity()) submit(true); }}>새로 가입</button>}
      </div>
      {msg && <p className={msg.ok ? "ok" : "error"} role="alert">{msg.text}</p>}
    </form>
  );
}

export function SignedIn({ user }: { user: User }) {
  return <p className="sub small">{user.email} <button style={{ minHeight: 30, marginLeft: 8 }} onClick={() => supabase.auth.signOut({ scope: "local" })}>로그아웃</button></p>;
}
