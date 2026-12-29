"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { useLedger } from "@/context/ledger";
import { portalInviteMessage } from "@/lib/portal/messages";
import { createDemoPortalToken, revokeDemoPortalStudent, saveDemoPortalToken } from "@/lib/portal/demo-store";
import { portalPath } from "@/lib/portal/paths";
import { studentName } from "@/lib/domain";
import { whatsAppLink } from "@/lib/phone";
import type { StudentView } from "@/lib/types";

const STORE_KEY = "slgh.portal.urls.v1";

export function PortalLinkActions({ student }: { student: StudentView }) {
  const ledger = useLedger();
  const [url, setUrl] = useState(() => readStoredUrl(student.id));
  const [pending, setPending] = useState(false);
  const school = ledger.school;
  if (!school || student.archivedAt) return null;

  const message = url
    ? portalInviteMessage({
        parentName: student.parentName,
        studentName: studentName(student),
        className: student.className,
        term: school.term,
        academicYear: school.academicYear,
        balance: student.balance,
        schoolName: school.name,
        schoolPhone: school.phone,
        portalUrl: url,
      })
    : "";
  const href = url ? whatsAppLink(student.parentPhone, message) : null;

  async function issue(rotate: boolean) {
    setPending(true);
    try {
      if (ledger.mode === "demo") {
        const token = createDemoPortalToken();
        saveDemoPortalToken(token, student.id);
        const next = `${window.location.origin}${portalPath(token)}`;
        writeStoredUrl(student.id, next);
        setUrl(next);
        ledger.report(rotate ? "New parent link ready. The old demo link is replaced on this device." : "Parent link ready.");
        return;
      }
      const response = await fetch("/api/portal/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: student.id, action: rotate ? "rotate" : "issue" }),
      });
      const body = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        if (!rotate && /already active/i.test(body.error ?? "")) {
          const stored = readStoredUrl(student.id);
          if (stored) {
            setUrl(stored);
            return;
          }
        }
        throw new Error(body.error || "The parent link could not be created.");
      }
      writeStoredUrl(student.id, body.url);
      setUrl(body.url);
      ledger.report(rotate ? "New parent link ready. The previous link no longer works." : "Parent link ready.");
    } catch (error) {
      ledger.report(error instanceof Error ? error.message : "The parent link could not be created.", "err");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-4 grid gap-2" data-testid="portal-link-actions">
      <p className="text-sm text-ink-700">Send a private fee page. The parent does not need an account.</p>
      {url ? <p className="break-all rounded-xl bg-mint-50 p-3 font-mono text-xs">{url}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => void issue(Boolean(url))}>
          {url ? "Create new link" : "Create parent link"}
        </Button>
        {url ? (
          <Button
            type="button"
            variant="ghost"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                ledger.report("Parent link copied.");
              } catch {
                ledger.report("The parent link could not be copied.", "err");
              }
            }}
          >
            Copy link
          </Button>
        ) : null}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center rounded-xl bg-[#128C4A] px-4 font-semibold text-white"
            onClick={() => {
              void ledger.logMessage({
                channel: "whatsapp",
                messageType: "portal",
                recipient: student.parentName,
                studentLabel: studentName(student),
                txnId: "",
                status: "opened",
              });
            }}
          >
            WhatsApp link
          </a>
        ) : null}
        {url ? (
          <Button
            type="button"
            variant="danger"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              try {
                if (ledger.mode === "demo") {
                  revokeDemoPortalStudent(student.id);
                } else {
                  const response = await fetch("/api/portal/links", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ studentId: student.id, action: "revoke" }),
                  });
                  const body = (await response.json()) as { error?: string };
                  if (!response.ok) throw new Error(body.error || "The parent link could not be revoked.");
                }
                clearStoredUrl(student.id);
                setUrl("");
                ledger.report("Parent link revoked. The old page no longer opens.");
              } catch (error) {
                ledger.report(error instanceof Error ? error.message : "The parent link could not be revoked.", "err");
              } finally {
                setPending(false);
              }
            }}
          >
            Revoke link
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function readStoredUrl(studentId: string): string {
  if (typeof window === "undefined") return "";
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "{}") as Record<string, string>;
    return parsed[studentId] ?? "";
  } catch {
    return "";
  }
}

function writeStoredUrl(studentId: string, url: string) {
  const parsed = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "{}") as Record<string, string>;
  parsed[studentId] = url;
  sessionStorage.setItem(STORE_KEY, JSON.stringify(parsed));
}

function clearStoredUrl(studentId: string) {
  const parsed = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "{}") as Record<string, string>;
  delete parsed[studentId];
  sessionStorage.setItem(STORE_KEY, JSON.stringify(parsed));
}
