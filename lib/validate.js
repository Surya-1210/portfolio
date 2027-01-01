// Shared by the browser form and the server route, so the rules cannot drift.
export function validate(f = {}) {
  const e = {};
  const s = (k) => (typeof f[k] === "string" ? f[k].trim() : "");
  if (s("name").length < 2 || s("name").length > 150) e.name = "Enter your name (2 to 150 characters).";
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(s("email")) || s("email").length > 150) e.email = "Enter a valid email address.";
  if (s("subject").length < 3 || s("subject").length > 150) e.subject = "Enter a subject (3 to 150 characters).";
  if (s("message").length < 10 || s("message").length > 4000) e.message = "Write at least 10 characters (4,000 maximum).";
  return e;
}
