"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ARTICLES, CATEGORIES, type Article } from "@/lib/knowledge";

export default function KnowledgeHub() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return ARTICLES.filter((article) => {
      const inCategory = category === "All" || article.category === category;
      const haystack = `${article.title} ${article.summary} ${article.tags.join(" ")} ${article.category}`.toLowerCase();
      return inCategory && (!term || haystack.includes(term));
    });
  }, [category, query]);

  const featured = ARTICLES[0];

  return (
    <div className="kh">
      <div className="kh-featured">
        <div>
          <span className="eco-kicker">Featured note</span>
          <h2>{featured.title}</h2>
          <p>{featured.summary}</p>
          <div className="kh-meta">
            <span>{featured.category}</span>
            <span>{featured.level}</span>
            <span>{featured.minutes} min read</span>
            <span>{new Date(featured.date).toLocaleDateString()}</span>
          </div>
          <Link href={`/knowledge/${featured.slug}`} className="eco-btn eco-btn-primary">
            Read the note →
          </Link>
        </div>
        <div className="kh-featured-art" aria-hidden="true">
          <span>{"{ }"}</span>
          <span>{"< />"}</span>
          <span>{"0 1"}</span>
          <span>{"#!"}</span>
        </div>
      </div>

      <div className="kh-toolbar">
        <div className="kh-search">
          <span aria-hidden="true">⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search notes, tags, topics…"
            aria-label="Search articles"
          />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">×</button>}
        </div>
        <div className="kh-categories" role="group" aria-label="Filter by category">
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              className={category === item ? "is-active" : ""}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="kh-count">
        {filtered.length} note{filtered.length === 1 ? "" : "s"}
        {query ? ` matching “${query}”` : ""}
      </div>

      <div className="kh-grid">
        {filtered.map((article: Article) => (
          <Link key={article.slug} href={`/knowledge/${article.slug}`} className="kh-card">
            <div className="kh-card-top">
              <span className="kh-cat">{article.category}</span>
              <span className="kh-min">{article.minutes} min</span>
            </div>
            <h3>{article.title}</h3>
            <p>{article.summary}</p>
            <div className="kh-tags">
              {article.tags.slice(0, 3).map((tag) => (
                <span key={tag}>#{tag}</span>
              ))}
            </div>
            <span className="kh-read">Read note →</span>
          </Link>
        ))}
        {filtered.length === 0 && (
          <div className="kh-empty">
            <b>No notes match that search.</b>
            <p>Try a broader term such as canvas, security, AI or performance.</p>
            <button type="button" className="eco-btn" onClick={() => { setQuery(""); setCategory("All"); }}>
              Reset filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
