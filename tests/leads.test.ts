import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLead, extractContact } from "../lib/leads";

describe("lead capture", () => {
  it("extracts an email address", () => {
    const contact = extractContact("You can reach me at client@example.com");
    assert.equal(contact.email, "client@example.com");
  });

  it("extracts an Instagram handle", () => {
    const contact = extractContact("my insta is @new.client_91");
    assert.equal(contact.instagram, "new.client_91");
  });

  it("notifies when a project request includes an email", () => {
    const lead = detectLead({
      messages: [
        {
          role: "user",
          content: "I want to build a website for my bakery. My email is baker@example.com",
        },
      ],
    });
    assert.equal(lead.hasIntent, true);
    assert.equal(lead.hasContact, true);
    assert.equal(lead.shouldNotify, true);
    assert.equal(lead.contact.email, "baker@example.com");
  });

  it("notifies for Hinglish project requests with an Instagram handle", () => {
    const lead = detectLead({
      prompt: "mujhe ek app banwani hai, insta @dev.client",
    });
    assert.equal(lead.shouldNotify, true);
    assert.equal(lead.contact.instagram, "dev.client");
  });

  it("collects a contact from an earlier turn", () => {
    const lead = detectLead({
      messages: [
        { role: "user", content: "I have a project for Dev. My email is lead@example.com" },
        { role: "assistant", content: "Great — what would you like to build?" },
        { role: "user", content: "A Telegram bot for my shop." },
      ],
    });
    assert.equal(lead.shouldNotify, true);
    assert.equal(lead.contact.email, "lead@example.com");
  });

  it("does not notify for portfolio questions", () => {
    assert.equal(
      detectLead({ prompt: "What projects has Dev built?" }).shouldNotify,
      false
    );
    assert.equal(
      detectLead({ prompt: "What is Dev's email address?" }).shouldNotify,
      false
    );
    assert.equal(
      detectLead({ prompt: "Tell me about INDFood." }).shouldNotify,
      false
    );
  });

  it("waits for a contact when intent is present but no details are shared", () => {
    const lead = detectLead({ prompt: "new client aaya hai, Dev ko bolo" });
    assert.equal(lead.hasIntent, true);
    assert.equal(lead.hasContact, false);
    assert.equal(lead.shouldNotify, false);
  });
});
