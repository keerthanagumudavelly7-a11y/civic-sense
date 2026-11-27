
const API_URL = "https://civicsense-r3gi.onrender.com";
// Prevents user-submitted text from running as HTML
function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

async function loadComplaints() {
    const complaintsList = document.getElementById("complaintsList");

    try {
        const response = await fetch(`${API_URL}/complaints`);

        if (!response.ok) {
            throw new Error("Unable to fetch complaints");
        }

        const data = await response.json();
        const complaints = data.complaints || [];

        // Sort complaints: Critical > High > Medium
        const priorityOrder = {
            "Critical": 1,
            "High": 2,
            "Medium": 3
        };

        complaints.sort((a, b) =>
            (priorityOrder[a.priority] || 4) -
            (priorityOrder[b.priority] || 4)
        );

        // Update dashboard statistics
        document.getElementById("totalCount").textContent = complaints.length;
        document.getElementById("pendingCount").textContent =
            complaints.filter(c => c.status === "Pending").length;
        document.getElementById("progressCount").textContent =
            complaints.filter(c => c.status === "In Progress").length;
        document.getElementById("resolvedCount").textContent =
            complaints.filter(c => c.status === "Resolved").length;

        if (complaints.length === 0) {
            complaintsList.innerHTML = "<p>No complaints have been submitted yet.</p>";
            return;
        }

        complaintsList.innerHTML = "";

        complaints.forEach(complaint => {
            const card = document.createElement("div");
            card.className = "complaint-card";

            card.innerHTML = `
                <div class="complaint-top">
                    <h3>${escapeHtml(complaint.category)}</h3>
                    <span class="priority">${escapeHtml(complaint.priority)} Priority</span>
                </div>

                <p><strong>Complaint ID:</strong> ${escapeHtml(complaint.id)}</p>
                <p><strong>Description:</strong> ${escapeHtml(complaint.description)}</p>
                <p><strong>Department:</strong> ${escapeHtml(complaint.department)}</p>
                <p><strong>Location:</strong> ${escapeHtml(complaint.latitude || "Not provided")},
                ${escapeHtml(complaint.longitude || "Not provided")}</p>
                <p><strong>Current Status:</strong> ${escapeHtml(complaint.status)}</p>

                <label>Update Status:</label><br>

                <select class="status-select">
                    <option value="Pending" ${complaint.status === "Pending" ? "selected" : ""}>Pending</option>
                    <option value="In Progress" ${complaint.status === "In Progress" ? "selected" : ""}>In Progress</option>
                    <option value="Resolved" ${complaint.status === "Resolved" ? "selected" : ""}>Resolved</option>
                </select>

                ${complaint.image ? `
                    <div class="complaint-image">
                        <p><strong>Reported Photo:</strong></p>
                        <img
                            src="${API_URL}/uploads/${encodeURIComponent(complaint.image)}"
                            alt="Reported civic issue"
                        >
                    </div>
                ` : ""}

                ${complaint.resolution_image ? `
                    <div class="complaint-image">
                        <p><strong>Resolution Photo:</strong></p>
                        <img
                            src="${API_URL}/uploads/${encodeURIComponent(complaint.resolution_image)}"
                            alt="Resolution proof"
                        >
                    </div>
                ` : `
                    <div class="resolve-box">
                        <label>Resolution Photo (after fix):</label><br>
                        <input type="file" class="resolve-file" accept="image/*">
                        <button type="button" class="resolve-btn">Mark Resolved with Photo</button>
                    </div>
                `}
            `;

            // Status dropdown
            const select = card.querySelector(".status-select");

            select.addEventListener("change", () => {
                updateStatus(complaint.id, select.value);
            });

            // Resolution photo upload
            const resolveBtn = card.querySelector(".resolve-btn");
            const resolveFile = card.querySelector(".resolve-file");

            if (resolveBtn) {
                resolveBtn.addEventListener("click", () => {
                    if (!resolveFile.files[0]) {
                        alert("Please choose the after-fix photo first.");
                        return;
                    }
                    resolveComplaint(complaint.id, resolveFile.files[0], resolveBtn);
                });
            }

            complaintsList.appendChild(card);
        });

    } catch (error) {
        complaintsList.textContent =
            "Could not load complaints. Make sure the Flask backend is running.";
        console.error(error);
    }
}

async function updateStatus(complaintId, newStatus) {
    try {
        const response = await fetch(
            `${API_URL}/complaints/${complaintId}/status`,
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ status: newStatus })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Status update failed");
        }

        alert("Complaint status updated successfully!");
        loadComplaints();

    } catch (error) {
        alert("Could not update status. Please try again.");
        console.error(error);
    }
}

async function resolveComplaint(complaintId, file, button) {
    const formData = new FormData();
    formData.append("image", file);

    button.disabled = true;
    button.textContent = "Uploading...";

    try {
        const response = await fetch(
            `${API_URL}/complaints/${complaintId}/resolve`,
            {
                method: "POST",
                body: formData
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Upload failed");
        }

        alert("Complaint resolved with proof photo!");
        loadComplaints();

    } catch (error) {
        alert("Could not upload proof: " + error.message);
        button.disabled = false;
        button.textContent = "Mark Resolved with Photo";
        console.error(error);
    }
}

loadComplaints();