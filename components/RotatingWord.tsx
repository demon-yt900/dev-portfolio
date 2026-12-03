"use client";

import { useEffect, useState } from "react";

export default function RotatingWord({ words }: { words: string[] }) {
  const [index, setIndex] = useState(0);
  const [text, setText] = useState(words[0] ?? "");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = words[index % words.length] ?? "";
    let timer: ReturnType<typeof setTimeout>;

    if (!deleting && text === current) {
      timer = setTimeout(() => setDeleting(true), 1700);
    } else if (deleting && text === "") {
      setDeleting(false);
      setIndex((n) => (n + 1) % words.length);
      return;
    } else {
      timer = setTimeout(
        () => {
          setText(
            deleting
              ? current.slice(0, Math.max(0, text.length - 1))
              : current.slice(0, text.length + 1)
          );
        },
        deleting ? 45 : 80
      );
    }

    return () => clearTimeout(timer);
  }, [text, deleting, index, words]);

  return (
    <span className="rotating-word">
      {text}
      <span className="rotating-caret" aria-hidden="true" />
    </span>
  );
}
