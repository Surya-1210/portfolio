const form = document.getElementById("form"), status = document.getElementById("status");
const opened = Date.now();
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  status.textContent = "Sending...";
  try {
    const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), elapsed: Date.now() - opened }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error);
    form.reset();
    status.textContent = "Thank you. Your message has been sent.";
  } catch (err) {
    status.textContent = err.message && !(err instanceof TypeError) ? err.message : "Your message could not be sent. Please email me instead.";
  }
  button.disabled = false;
});
