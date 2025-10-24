const apiInput = document.getElementById("api");
apiInput.value = localStorage.getItem("tldr_api_base") || "http://127.0.0.1:5057";
apiInput.addEventListener("change", () =>
    localStorage.setItem("tldr_api_base", apiInput.value)
);

document.getElementById("go").addEventListener("click", async () => {
    const out = document.getElementById("out");
    out.textContent = "Working…";

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const url = tab?.url || "";
        const resp = await fetch(`${apiInput.value}/api/summarize`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url, sort: "top" })
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data?.error || `Status ${resp.status}`);
        out.textContent = data.summary || "(no TL;DR)";
    } catch (e) {
        out.textContent = "Error: " + e.message;
    }
});
