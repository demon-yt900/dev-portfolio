import type { Metadata } from "next";
import ApiLab from "@/components/api-lab/ApiLab";
import "./api-lab.css";

export const metadata: Metadata = {
  title: "API Testing Lab — guarded REST client",
  description:
    "Send GET, POST, PUT, PATCH and DELETE requests through an SSRF-guarded proxy. Inspect status, headers, timing and body, and copy a cURL command.",
};

export default function ApiLabPage() {
  return (
    <div className="eco-page">
      <header className="api-page-head">
        <div>
          <span className="eco-kicker">API testing lab</span>
          <h1>
            Test an endpoint <em>without opening a terminal</em>.
          </h1>
          <p>
            A small REST client with methods, headers, JSON bodies, status,
            timing, response headers and cURL export. The server proxy blocks
            localhost and private network targets.
          </p>
        </div>
        <span className="eco-chip eco-chip-live">SSRF guard · 30 req/min</span>
      </header>

      <ApiLab />
    </div>
  );
}
