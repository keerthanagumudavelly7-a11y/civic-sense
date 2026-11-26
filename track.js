/*
 CIVIX TRACKING PAGE
 Demo version — we will connect the real database later.
*/

// Set to false to read real complaints from the Flask backend.
// If the backend is offline, the demo ticket still works.
const DEMO_MODE = false;
const API_URL = "https://civicsense-r3gi.onrender.com/";

const demoComplaints = {
    "CIVIX-2026-001": {
        ticketId: "CIVIX-2026-001",
        title: "Road damage near Miyapur",
        category: "Road & Infrastructure",
        department: "Municipal Engineering",
        priority: "High",
        status: "in_progress",
        reportedAt: "24 Nov 2026, 10:30 AM",
        updatedAt: "24 Nov 2026, 11:15 AM",
        latestUpdate: "Repair team assigned to the reported location.",
        locationName: "Miyapur, Hyderabad",
        latitude: 17.4968,
        longitude: 78.3594,
        resolutionImage: ""
    }
};

const form = document.getElementById("trackForm");
const ticketInput = document.getElementById("ticketInput");
const resultSection = document.getElementById("resultSection");
const emptyState = document.getElementById("emptyState");
const errorMessage = document.getElementById("errorMessage");

let map;
let mapMarker;

// TICKET SEARCH
form.addEventListener("submit", async function(event) {
    event.preventDefault();

    const ticketId = ticketInput.value.trim().toUpperCase();

    if (!ticketId) return;

    hideError();

    try {
        const complaint = await getComplaint(ticketId);

        if (!complaint) {
            showError("Ticket ID not found. Please check and try again.");
            resultSection.classList.add("hidden");
            emptyState.classList.remove("hidden");
            return;
        }

        renderComplaint(complaint);

    } catch (error) {
        showError(error.message || "Unable to load complaint.");
    }
});

// GET COMPLAINT DETAILS
async function getComplaint(ticketId) {

    // The demo ticket always works (useful for presentations)
    if (demoComplaints[ticketId]) return demoComplaints[ticketId];
    if (DEMO_MODE) return null;

    let response;
    try {
        // Uses the same GET /complaints endpoint as the authority dashboard
        response = await fetch(`${API_URL}/complaints`);
    } catch (e) {
        throw new Error("Cannot reach the server. Is the Flask backend running?");
    }

    if (!response.ok) throw new Error("Complaint lookup failed.");

    const data = await response.json();
    const list = data.complaints || [];

    // Accept "7", "CIVIX-7" or "CIVIX-2026-007" style input
    const wanted = ticketId.replace(/^CIVIX-(\d{4}-)?/, "").replace(/^0+(?=\d)/, "");
    const found = list.find(c =>
        String(c.id).toUpperCase() === ticketId ||
        String(c.id).replace(/^0+(?=\d)/, "") === wanted
    );

    return found ? fromBackend(found) : null;
}

// Convert a backend row into the shape this page displays
function fromBackend(c) {
    const messages = {
        submitted: "Your complaint has been received and is awaiting review.",
        assigned: "Your complaint has been assigned to the department.",
        in_progress: "The department is working on this issue.",
        resolved: "This issue has been resolved. Thank you for reporting!"
    };
    const status = normaliseStatus(c.status);
    const when = c.created_at || c.timestamp || "";

    return {
        ticketId: String(c.id),
        title: c.title || `${c.category} issue`,
        category: c.category,
        department: c.department,
        priority: c.priority,
        status: c.status,
        reportedAt: when || "—",
        updatedAt: c.updated_at || "",
        latestUpdate: messages[status],
        locationName: c.latitude && c.longitude
            ? `${Number(c.latitude).toFixed(4)}, ${Number(c.longitude).toFixed(4)}`
            : "Location not provided",
        latitude: c.latitude,
        longitude: c.longitude,
        // Show the after-photo only once resolved, if backend provides one
        resolutionImage: c.resolution_image
            ? `${API_URL}/uploads/${encodeURIComponent(c.resolution_image)}`
            : ""
    };
}

// DISPLAY COMPLAINT
function renderComplaint(complaint) {

    emptyState.classList.add("hidden");
    resultSection.classList.remove("hidden");

    setText("ticketNumber", complaint.ticketId);
    setText("complaintTitle", complaint.title || complaint.description);
    setText("categoryValue", complaint.category);
    setText("departmentValue", complaint.department);
    setText("priorityValue", complaint.priority);
    setText("reportedValue", complaint.reportedAt);
    setText("latestUpdate", complaint.latestUpdate);
    setText("updatedAt", complaint.updatedAt);
    setText("mapCaption", complaint.locationName);

    const badge = document.getElementById("statusBadge");

    badge.textContent = statusLabel(complaint.status);
    badge.className =
        "status-badge status-" + normaliseStatus(complaint.status);

    renderTimeline(complaint.status);
    renderMap(complaint);
    renderProof(complaint.resolutionImage);
}

// NORMALISE STATUS
function normaliseStatus(status) {

    const value = String(status || "")
        .toLowerCase()
        .replaceAll(" ", "_");

    if (["submitted", "received", "pending"].includes(value))
        return "submitted";

    if (["assigned", "under_review", "review"].includes(value))
        return "assigned";

    if (["in_progress", "work_in_progress", "working"].includes(value))
        return "in_progress";

    if (["resolved", "completed", "closed"].includes(value))
        return "resolved";

    return "submitted";
}

// STATUS LABEL
function statusLabel(status) {

    const labels = {
        submitted: "SUBMITTED",
        assigned: "ASSIGNED",
        in_progress: "IN PROGRESS",
        resolved: "RESOLVED"
    };

    return labels[normaliseStatus(status)];
}

// PROGRESS TIMELINE
function renderTimeline(status) {

    const current = {
        submitted: 0,
        assigned: 1,
        in_progress: 2,
        resolved: 3
    }[normaliseStatus(status)];

    document.querySelectorAll(".timeline-step")
        .forEach((step, index) => {

            const completed = index < current || current === 3;
            const active = index === current;

            step.classList.toggle("complete", completed);
            step.classList.toggle("current", active);

            const circle = step.querySelector(".step-circle");

            circle.textContent = completed
                ? "✓"
                : active ? "•" : "○";
        });

    document.getElementById("timelineFill")
        .style.width = `${(current / 3) * 100}%`;
}

// MAP
function renderMap(complaint) {

    const missing = v => v === "" || v === null || v === undefined;
    const lat = missing(complaint.latitude) ? NaN : Number(complaint.latitude);
    const lon = missing(complaint.longitude) ? NaN : Number(complaint.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        document.getElementById("complaintMap").textContent =
            "Location was not provided.";
        document.getElementById("openMapLink").href = "#";
        return;
    }

    if (!window.L) {
        document.getElementById("complaintMap").textContent =
            "Map could not load. Check your internet connection.";
        return;
    }

    if (!map) {

        map = L.map("complaintMap").setView([lat, lon], 15);

        L.tileLayer(
            "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
            {
                maxZoom: 19,
                subdomains: "abcd",
                attribution: "&copy; OpenStreetMap contributors &copy; CARTO"
            }
        ).addTo(map);

    } else {
        map.setView([lat, lon], 15);
    }

    if (mapMarker) {
        map.removeLayer(mapMarker);
    }

    mapMarker = L.marker([lat, lon])
        .addTo(map)
        .bindPopup(
            `<strong>${escapeHtml(complaint.title)}</strong>`
        )
        .openPopup();

    document.getElementById("openMapLink").href =
        `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`;

    setTimeout(() => map.invalidateSize(), 100);
}

// RESOLUTION PROOF
function renderProof(imageUrl) {

    const proof = document.getElementById("resolutionProof");

    proof.innerHTML = "";
    proof.classList.add("hidden");

    if (!imageUrl) return;

    const heading = document.createElement("strong");
    heading.textContent = "Resolution proof";

    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = "Resolution proof";

    proof.append(heading, image);
    proof.classList.remove("hidden");
}

// HELPER FUNCTIONS
function setText(id, value) {
    document.getElementById(id).textContent = value ?? "";
}

function showError(message) {
    errorMessage.textContent = message;
    errorMessage.classList.remove("hidden");
}

function hideError() {
    errorMessage.textContent = "";
    errorMessage.classList.add("hidden");
}

function escapeHtml(value) {

    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// SUPPORT URL TICKET SEARCH
const params = new URLSearchParams(window.location.search);
const prefilledTicket = params.get("ticket");

if (prefilledTicket) {
    ticketInput.value = prefilledTicket;
    form.requestSubmit();
}