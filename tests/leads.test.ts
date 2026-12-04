import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLead, extractBudget, extractContact, extractName, extractProject } from "../lib/leads";

describe("lead capture", () => {
  it("extracts the visitor name from Hinglish text", () => {
    assert.equal(
      extractName("Mera name Rahul Prajapati hae meri email client@example.com hae"),
      "Rahul Prajapati"
    );
    assert.equal(extractName("My name is John Smith and I need an app"), "John Smith");
  });

  it("extracts and formats a budget", () => {
    assert.equal(extractBudget("mera budget hae 20000"), "₹20,000");
    assert.equal(extractBudget("budget is 25k"), "₹25,000");
    assert.equal(extractBudget("around 1.5 lakh"), "₹1,50,000");
    assert.equal(extractBudget("no numbers here"), undefined);
  });

  it("extracts the project type", () => {
    assert.equal(extractProject("mujhe ek app banwana chahta hu"), "App");
    assert.equal(extractProject("I need a restaurant website"), "Website");
    assert.equal(extractProject("build me a telegram bot"), "Bot");
  });

  it("extracts an email address", () => {
    const contact = extractContact("You can reach me at client@example.com");
    assert.equal(contact.email, "client@example.com");
  });

  it("extracts an Instagram handle", () => {
    const contact = extractContact("my insta is @new.client_91");
    assert.equal(contact.instagram, "new.client_91");
  });

  it("does not notify for a project request alone", () => {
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
    assert.equal(lead.hasForwardRequest, false);
    assert.equal(lead.shouldNotify, false);
  });

  it("notifies when the visitor asks to forward their message to Dev", () => {
    const lead = detectLead({
      messages: [
        { role: "user", content: "I want to build a website. My email is baker@example.com" },
        { role: "assistant", content: "Great — what features do you need?" },
        { role: "user", content: "Dev ko mera message bhej do" },
      ],
    });
    assert.equal(lead.hasForwardRequest, true);
    assert.equal(lead.shouldNotify, true);
    assert.equal(lead.contact.email, "baker@example.com");
  });

  it("recognises common Hinglish forward phrases", () => {
    for (const prompt of [
      "Dev ko mera ye msg pahuncha do",
      "use send krdo",
      "use bhejdo",
      "usse related ho to bhejde",
      "mera msg dev ko forward kar do",
      "ye message Dev tak pahuncha do",
    ]) {
      assert.equal(detectLead({ prompt }).shouldNotify, true, prompt);
    }
  });

  it("notifies even without a contact when explicitly asked", () => {
    const lead = detectLead({ prompt: "Dev ko mera message bhej do" });
    assert.equal(lead.hasContact, false);
    assert.equal(lead.shouldNotify, true);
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

  it("does not notify for project intent without a forward request", () => {
    const lead = detectLead({ prompt: "new client aaya hai, mujhe app banwani hai" });
    assert.equal(lead.hasIntent, true);
    assert.equal(lead.hasForwardRequest, false);
    assert.equal(lead.shouldNotify, false);
  });
});
