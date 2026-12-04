import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ARTICLES, getArticle } from "@/lib/knowledge";
import { renderMarkdown } from "@/lib/markdown";
import "../knowledge.css";

type Params = { slug: string };

export function generateStaticParams() {
  return ARTICLES.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const article = getArticle(slug);
  if (!article) return { title: "Note not found" };
  return {
    title: `${article.title} — Knowledge Hub`,
    description: article.summary,
  };
}

export default async function ArticlePage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const article = getArticle(slug);
  if (!article) notFound();

  const index = ARTICLES.findIndex((item) => item.slug === article.slug);
  const next = ARTICLES[(index + 1) % ARTICLES.length];

  return (
    <div className="eco-page">
      <article className="art">
        <Link href="/knowledge" className="art-back">
          ← All notes
        </Link>

        <header className="art-head">
          <span className="eco-kicker">{article.category}</span>
          <h1>{article.title}</h1>
          <p>{article.summary}</p>
          <div className="art-meta">
            <span>{article.level}</span>
            <span>{article.minutes} min read</span>
            <span>{new Date(article.date).toLocaleDateString()}</span>
            {article.tags.map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </div>
        </header>

        <div
          className="art-body"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(article.body) }}
        />

        <footer className="art-foot">
          <Link href="/knowledge" className="art-back">
            ← Back to the hub
          </Link>
          <Link href={`/knowledge/${next.slug}`} className="art-next">
            <small>Next note</small>
            <b>{next.title} →</b>
          </Link>
        </footer>
      </article>
    </div>
  );
}
