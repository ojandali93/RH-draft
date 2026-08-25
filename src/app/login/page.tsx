"use client";

import { useActionState } from "react";
import { sendMagicLink, type SendLinkState } from "./actions";

const initialState: SendLinkState = { ok: false, message: "" };

export default function LoginPage() {
  const [state, formAction, isPending] = useActionState(sendMagicLink, initialState);

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-8 pt-12 sm:pt-20">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Draft Queue</h1>
        <p className="text-sm text-ink-muted">
          Single-user tool. Sign in with the one allowed address to continue.
        </p>
      </div>

      {state.ok ? (
        <p className="rounded-lg border border-grade-gem bg-grade-gem-wash px-4 py-3 text-center text-sm text-grade-gem">
          {state.message}
        </p>
      ) : (
        <form action={formAction} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            Email
            <input
              type="email"
              name="email"
              required
              autoFocus
              autoComplete="email"
              className="rounded-md border border-line bg-surface px-3 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={isPending}
            className="rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink hover:opacity-90 disabled:opacity-40"
          >
            {isPending ? "Sending…" : "Send sign-in link"}
          </button>
          {state.message && <p className="text-sm text-danger">{state.message}</p>}
        </form>
      )}
    </div>
  );
}
