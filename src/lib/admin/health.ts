import { paystackMode, readPaystackEnv } from "@/lib/paystack/adapter";
import { readSmsEnv, smsIsLive } from "@/lib/sms/adapter";

export type HealthFlag = {
  id: string;
  label: string;
  ok: boolean;
};

export type HealthSnapshot = {
  flags: HealthFlag[];
};

function present(value: string | undefined): boolean {
  return Boolean(value?.trim());
}

export function integrationHealth(env: Record<string, string | undefined> = process.env): HealthSnapshot {
  const sms = readSmsEnv(env);
  const paystack = readPaystackEnv(env);
  const smsKeys = present(sms.SMS_API_KEY) && (sms.SMS_PROVIDER?.trim().toLowerCase() !== "hubtel" || present(sms.SMS_CLIENT_ID));
  return {
    flags: [
      { id: "paystack", label: "Paystack keys present", ok: paystackMode(paystack) !== "missing" },
      { id: "sms_live", label: "SMS live", ok: smsIsLive(sms) },
      { id: "sms_keys", label: "SMS provider keys present", ok: smsKeys },
      {
        id: "supabase_secret",
        label: "Supabase secret key present",
        ok: present(env.SUPABASE_SECRET_KEY) || present(env.SUPABASE_SERVICE_ROLE_KEY),
      },
    ],
  };
}

export function healthContainsSecret(payload: unknown, env: Record<string, string | undefined> = process.env): boolean {
  const text = JSON.stringify(payload);
  const secrets = [
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.SMS_API_KEY,
    env.SMS_CLIENT_ID,
    env.PAYSTACK_SECRET_KEY,
    env.PAYSTACK_PUBLIC_KEY,
    env.ADMIN_EMAILS,
  ].filter((value): value is string => Boolean(value && value.trim().length >= 6));
  return secrets.some((secret) => text.includes(secret));
}
