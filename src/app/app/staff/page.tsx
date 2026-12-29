"use client";

import { useEffect, useState } from "react";
import { Button, Card, Field, SelectInput, TextInput } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { INVITE_ROLES, roleLabel, type InviteRole, type SchoolInvite, type SchoolMember, type SchoolRole } from "@/lib/staff/roles";

export default function StaffPage() {
  const ledger = useLedger();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<InviteRole>("bursar");
  const [liveMembers, setLiveMembers] = useState<SchoolMember[] | null>(null);
  const members = liveMembers ?? ledger.members;
  const [invites, setInvites] = useState<SchoolInvite[]>([]);
  const [message, setMessage] = useState("");
  const [fallbackLink, setFallbackLink] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (ledger.mode !== "live" || !ledger.canManageStaff) return;
    fetch("/api/staff")
      .then(async (response) => {
        const body = (await response.json()) as { members?: Array<Record<string, string>>; invites?: Array<Record<string, string>>; error?: string };
        if (!response.ok) throw new Error(body.error || "Staff could not be loaded.");
        setLiveMembers((body.members ?? []).map((row) => ({
          id: row.id,
          userId: row.user_id,
          schoolId: ledger.school?.id ?? "",
          role: row.role as SchoolRole,
          fullName: row.full_name,
          email: row.email,
          createdAt: row.created_at,
        })));
        setInvites((body.invites ?? []).map((row) => ({
          id: row.id,
          email: row.email,
          role: row.role as InviteRole,
          status: row.status as SchoolInvite["status"],
          expiresAt: row.expires_at,
          createdAt: row.created_at,
        })));
      })
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Staff could not be loaded."));
  }, [ledger.canManageStaff, ledger.mode, ledger.school?.id]);

  if (!ledger.canManageStaff) {
    return (
      <Card title="Staff">
        <p className="text-sm text-ink-700">Only the owner can invite staff or change roles.</p>
        {ledger.mode === "demo" ? (
          <p className="mt-3 text-sm text-ink-400">Current demo role: {roleLabel(ledger.role)}</p>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-2xl font-semibold">Staff</h1>
        <p className="mt-1 text-sm text-ink-700">Give the bursar and accountant their own logins. Payments and imports will show who did the work.</p>
      </div>
      {ledger.mode === "demo" ? (
        <Card title="Demo roles">
          <p className="mb-3 text-sm text-ink-700">Switch the demo login to see what a bursar or viewer can do.</p>
          <div className="flex flex-wrap gap-2">
            {(["owner", "bursar", "viewer"] as const).map((item) => (
              <Button key={item} type="button" variant={ledger.role === item ? "primary" : "ghost"} onClick={() => ledger.setDemoRole(item)}>
                {roleLabel(item)}
              </Button>
            ))}
          </div>
        </Card>
      ) : null}
      <Card title="Invite staff">
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setError("");
            setMessage("");
            setFallbackLink("");
            try {
              if (ledger.mode === "demo") {
                const { DemoLedger } = await import("@/lib/demo/store");
                new DemoLedger().inviteStaff(email, role, fullName);
                setLiveMembers(new DemoLedger().members());
                setMessage("Demo invite saved on this device.");
                return;
              }
              const response = await fetch("/api/staff", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, role, fullName }),
              });
              const body = (await response.json()) as { error?: string; message?: string; fallbackLink?: string | null };
              if (!response.ok) throw new Error(body.error || "The invite could not be sent.");
              setMessage(body.message ?? "Invite saved.");
              setFallbackLink(body.fallbackLink ?? "");
              setEmail("");
              setFullName("");
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "The invite could not be sent.");
            }
          }}
        >
          <Field label="Name">
            <TextInput value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Akosua Boateng" />
          </Field>
          <Field label="Email">
            <TextInput type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder="bursar@school.edu.gh" />
          </Field>
          <Field label="Role">
            <SelectInput value={role} onChange={(event) => setRole(event.target.value as InviteRole)}>
              {INVITE_ROLES.map((item) => <option key={item} value={item}>{roleLabel(item)}</option>)}
            </SelectInput>
          </Field>
          <Button type="submit">Send invite</Button>
        </form>
        {message ? <p className="mt-3 text-sm text-forest-800">{message}</p> : null}
        {fallbackLink ? <p className="mt-2 break-all text-sm text-ink-700">Invite link: {fallbackLink}</p> : null}
        {error ? <p className="mt-2 text-sm text-clay-700">{error}</p> : null}
      </Card>
      <Card title="People with access">
        <ul className="grid gap-3">
          {members.map((member) => (
            <li key={member.id} className="rounded-2xl border border-mint-200 p-3">
              <p className="font-semibold">{member.fullName || member.email || "Staff"}</p>
              <p className="text-sm text-ink-400">{member.email} · {roleLabel(member.role)}</p>
              {member.role !== "owner" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <SelectInput
                    value={member.role}
                    aria-label={`Role for ${member.email}`}
                    onChange={async (event) => {
                      const next = event.target.value as InviteRole;
                      if (ledger.mode === "demo") {
                        const { DemoLedger } = await import("@/lib/demo/store");
                        new DemoLedger().changeStaffRole(member.id, next);
                        setLiveMembers(new DemoLedger().members());
                        return;
                      }
                      await fetch("/api/staff", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: member.id, role: next }) });
                    }}
                  >
                    {INVITE_ROLES.map((item) => <option key={item} value={item}>{roleLabel(item)}</option>)}
                  </SelectInput>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={async () => {
                      if (ledger.mode === "demo") {
                        const { DemoLedger } = await import("@/lib/demo/store");
                        new DemoLedger().removeStaff(member.id);
                        setLiveMembers(new DemoLedger().members());
                        return;
                      }
                      await fetch("/api/staff", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: member.id }) });
                    }}
                  >
                    Remove access
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      {invites.filter((invite) => invite.status === "pending").length ? (
        <Card title="Pending invites">
          <ul className="grid gap-2 text-sm">
            {invites.filter((invite) => invite.status === "pending").map((invite) => (
              <li key={invite.id}>{invite.email} · {roleLabel(invite.role)}</li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
