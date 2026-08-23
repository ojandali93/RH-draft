"use client";

import { useState, useTransition } from "react";
import { ImageDropzone } from "@/components/ImageDropzone";
import { createSubmission } from "./actions";

export default function SubmitPage() {
  const [redditUrl, setRedditUrl] = useState("");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [cardName, setCardName] = useState("");
  const [setName, setSetName] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const formData = new FormData();
    formData.set("reddit_url", redditUrl);
    formData.set("title", title);
    formData.set("author", author);
    formData.set("card_name", cardName);
    formData.set("set_name", setName);
    formData.set("note", note);
    for (const file of files) {
      formData.append("images", file);
    }

    startTransition(async () => {
      try {
        await createSubmission(formData);
      } catch (err) {
        // NEXT_REDIRECT throws internally on success — only surface real
        // failures to the founder.
        if (err instanceof Error && err.message !== "NEXT_REDIRECT") {
          setError(err.message);
        }
      }
    });
  };

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <h1 className="text-xl font-semibold">New submission</h1>
      <p className="text-sm text-neutral-500">
        Paste a link to a post you found on r/PokeGrading yourself, drop in
        the card images, and add anything worth noting. Nothing here talks
        to Reddit — you found this post by browsing normally.
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Reddit post URL
          <input
            type="url"
            required
            value={redditUrl}
            onChange={(e) => setRedditUrl(e.target.value)}
            placeholder="https://www.reddit.com/r/PokeGrading/comments/..."
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Post title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Author (u/...)
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Card name (optional)
            <input
              type="text"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
              placeholder="Charizard"
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Set name (optional)
            <input
              type="text"
              value={setName}
              onChange={(e) => setSetName(e.target.value)}
              placeholder="Base Set"
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-col gap-1 text-sm font-medium">
          Card images
          <ImageDropzone files={files} onChange={setFiles} disabled={isPending} />
          <p className="text-xs font-normal text-neutral-400">
            The grading model needs a front and a back — the first image
            you add is sent as the front, the second as the back. Extra
            images beyond that aren&rsquo;t used for grading yet.
          </p>
        </div>

        <label className="flex flex-col gap-1 text-sm font-medium">
          Note (optional)
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Anything the grading model or draft should know"
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-normal focus:border-neutral-500 focus:outline-none"
          />
        </label>

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={isPending}
          className="self-start rounded-md bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {isPending ? "Saving…" : "Save submission"}
        </button>
      </form>
    </div>
  );
}
