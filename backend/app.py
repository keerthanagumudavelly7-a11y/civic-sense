import os
from werkzeug.utils import secure_filename
from flask import request, jsonify
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from werkzeug.utils import secure_filename
from pathlib import Path
import sqlite3
import uuid
import base64
import json

from openai import OpenAI

app = Flask(__name__)
CORS(app)

# Project folders
BASE_DIR = Path(__file__).resolve().parent
UPLOAD_FOLDER = BASE_DIR / "uploads"
DATABASE = BASE_DIR / "civix.db"

UPLOAD_FOLDER.mkdir(exist_ok=True)

app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png"}


# DATABASE SETUP
def init_db():
    with sqlite3.connect(DATABASE) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS complaints (
                id TEXT PRIMARY KEY,
                description TEXT NOT NULL,
                category TEXT NOT NULL,
                department TEXT NOT NULL,
                priority TEXT NOT NULL,
                latitude TEXT,
                longitude TEXT,
                image TEXT NOT NULL,
                status TEXT DEFAULT 'Pending'
            )
        """)

        # Add resolution_image to older databases, too
        columns = [
            row[1] for row in conn.execute(
                "PRAGMA table_info(complaints)"
            ).fetchall()
        ]

        if "resolution_image" not in columns:
            conn.execute(
                "ALTER TABLE complaints ADD COLUMN resolution_image TEXT"
            )


# BASIC ISSUE CLASSIFICATION
def classify_issue(description):
    text = description.lower()

    categories = {
        "Pothole": ["pothole", "road damage", "broken road"],
        "Garbage": ["garbage", "waste", "rubbish", "trash"],
        "Water Leakage": ["water leakage", "water leak", "pipe leak"],
        "Drainage": ["drainage", "sewage", "blocked drain"],
        "Streetlight": ["streetlight", "street light", "dark road"],
        "Road Blockage": ["road blockage", "blocked road"]
    }

    for category, keywords in categories.items():
        if any(word in text for word in keywords):
            return category

    return "Other"


# DEPARTMENT ASSIGNMENT
def assign_department(category):
    departments = {
        "Pothole": "Road Maintenance Department",
        "Garbage": "Sanitation Department",
        "Water Leakage": "Water Supply Department",
        "Drainage": "Drainage Department",
        "Streetlight": "Electrical Department",
        "Road Blockage": "Traffic Department",
        "Other": "General Civic Department"
    }

    return departments.get(category, "General Civic Department")


# DEMO PRIORITY ESTIMATION
def calculate_priority(description):
    text = description.lower()

    critical_words = [
        "electrical wire", "live wire", "fire",
        "building collapse", "trapped people"
    ]

    high_words = [
        "accident", "major flooding",
        "severe flooding", "dangerous"
    ]

    if any(word in text for word in critical_words):
        return "Critical"

    if any(word in text for word in high_words):
        return "High"

    return "Medium"


# HOME ROUTE
@app.route("/")
def home():
    return jsonify({
        "project": "CIVIX",
        "message": "CIVIX Backend is running!",
        "status": "success"
    })


# TEST ROUTE
@app.route("/test")
def test():
    return jsonify({
        "message": "Backend connection successful!"
    })


# SUBMIT COMPLAINT
@app.route("/complaints", methods=["POST"])
def submit_complaint():

    description = request.form.get("description", "").strip()
    image = request.files.get("image")

    latitude = request.form.get("latitude")
    longitude = request.form.get("longitude")

    if not description:
        return jsonify({"error": "Description is required"}), 400

    if not image or not image.filename:
        return jsonify({"error": "Please upload an image"}), 400

    extension = image.filename.rsplit(".", 1)[-1].lower()

    if extension not in ALLOWED_EXTENSIONS:
        return jsonify({"error": "Only JPG and PNG images are allowed"}), 400

    # Generate unique complaint ID
    complaint_id = "CIVIX-" + uuid.uuid4().hex[:8].upper()

    # Save uploaded image
    safe_name = secure_filename(image.filename)
    filename = complaint_id + "_" + safe_name

    image_path = UPLOAD_FOLDER / filename
    image.save(image_path)

    # Process complaint
    category = classify_issue(description)
    department = assign_department(category)
    priority = calculate_priority(description)

    # Save to database
    with sqlite3.connect(DATABASE) as conn:
        conn.execute("""
            INSERT INTO complaints
            (id, description, category, department,
             priority, latitude, longitude, image)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            complaint_id,
            description,
            category,
            department,
            priority,
            latitude,
            longitude,
            filename
        ))

    return jsonify({
        "message": "Complaint submitted successfully",
        "complaint_id": complaint_id,
        "category": category,
        "department": department,
        "priority": priority,
        "status": "Pending"
    }), 201




# AI COMPLAINT ANALYSIS (NEW)
@app.route("/analyze-complaint", methods=["POST"])
def analyze_complaint():
    description = request.form.get("description", "").strip()
    image = request.files.get("image")

    if not description:
        return jsonify({"error": "Please enter a complaint description."}), 400
    if not image or not image.filename:
        return jsonify({"error": "Please upload a complaint image."}), 400

    extension = image.filename.rsplit(".", 1)[-1].lower() if "." in image.filename else ""
    if extension not in ALLOWED_EXTENSIONS:
        return jsonify({"error": "Only JPG and PNG images are allowed."}), 400

    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        return jsonify({"error": "AI is not configured. Add OPENAI_API_KEY to the backend environment."}), 503

    try:
        image_bytes = image.read()
        encoded_image = base64.b64encode(image_bytes).decode("utf-8")
        mime_type = "image/jpeg" if extension in {"jpg", "jpeg"} else "image/png"

        client = OpenAI(api_key=api_key)
        response = client.responses.create(
            model=os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
            input=[{
                "role": "user",
                "content": [
                    {"type": "input_text", "text": (
                        "Analyze this civic complaint text and photo. Treat the photo as evidence, "
                        "but do not assume details that are not visible or stated. Return ONLY valid JSON "
                        "with keys: category, priority, department, summary. Category must be one of "
                        "Pothole, Garbage, Water Leakage, Drainage, Streetlight, Road Blockage, Other. "
                        "Priority must be Critical, High, Medium, or Low. Departments should be one of "
                        "Road Maintenance Department, Sanitation Department, Water Supply Department, "
                        "Drainage Department, Electrical Department, Traffic Department, or General Civic Department. "
                        "Critical is reserved for an immediate serious safety threat; High for urgent hazards; "
                        "Medium for routine issues; Low for minor issues. Summary should be one concise sentence. "
                        "Complaint description: " + description
                    )},
                    {"type": "input_image", "image_url": f"data:{mime_type};base64,{encoded_image}"}
                ]
            }],
        )

        result_text = response.output_text.strip()
        result_text = result_text.removeprefix("```json").removesuffix("```").strip()
        result = json.loads(result_text)

        allowed_categories = {"Pothole", "Garbage", "Water Leakage", "Drainage", "Streetlight", "Road Blockage", "Other"}
        allowed_priorities = {"Critical", "High", "Medium", "Low"}
        allowed_departments = {
            "Road Maintenance Department", "Sanitation Department", "Water Supply Department",
            "Drainage Department", "Electrical Department", "Traffic Department",
            "General Civic Department"
        }
        if result.get("category") not in allowed_categories:
            result["category"] = "Other"
        if result.get("priority") not in allowed_priorities:
            result["priority"] = "Medium"
        if result.get("department") not in allowed_departments:
            result["department"] = assign_department(result["category"])
        result["summary"] = str(result.get("summary", description))[:500]
        return jsonify(result), 200

    except json.JSONDecodeError:
        return jsonify({"error": "AI returned an unexpected response. Please try again."}), 502
    except Exception as exc:
        app.logger.exception("AI complaint analysis failed")
        return jsonify({"error": "AI analysis failed. Please try again later."}), 502


# DISPLAY UPLOADED IMAGES
@app.route("/uploads/<path:filename>")
def get_uploaded_image(filename):
    return send_from_directory(UPLOAD_FOLDER, filename)


# GET ALL COMPLAINTS
@app.route("/complaints", methods=["GET"])
def get_complaints():

    with sqlite3.connect(DATABASE) as conn:
        conn.row_factory = sqlite3.Row

        rows = conn.execute(
            "SELECT * FROM complaints ORDER BY rowid DESC"
        ).fetchall()

    complaints = []

    for row in rows:
        complaints.append(dict(row))

    return jsonify({
        "total": len(complaints),
        "complaints": complaints
    })


# UPDATE COMPLAINT STATUS
@app.route("/complaints/<complaint_id>/status", methods=["PUT"])
def update_status(complaint_id):

    data = request.get_json(silent=True) or {}
    new_status = data.get("status")

    allowed_statuses = [
        "Pending",
        "In Progress",
        "Resolved"
    ]

    if new_status not in allowed_statuses:
        return jsonify({
            "error": "Invalid status"
        }), 400

    with sqlite3.connect(DATABASE) as conn:

        cursor = conn.execute(
            "UPDATE complaints SET status = ? WHERE id = ?",
            (new_status, complaint_id)
        )

        if cursor.rowcount == 0:
            return jsonify({
                "error": "Complaint not found"
            }), 404

    return jsonify({
        "message": "Status updated successfully",
        "complaint_id": complaint_id,
        "status": new_status
    })

# RESOLVE COMPLAINT WITH PHOTO
@app.route("/complaints/<complaint_id>/resolve", methods=["POST"])
def resolve_complaint(complaint_id):

    file = request.files.get("image")

    if not file or not file.filename:
        return jsonify({"error": "Resolution photo required"}), 400

    extension = file.filename.rsplit(".", 1)[-1].lower()
    if extension not in ALLOWED_EXTENSIONS:
        return jsonify({"error": "Only JPG and PNG images are allowed"}), 400

    filename = f"resolved_{complaint_id}_{secure_filename(file.filename)}"

    with sqlite3.connect(DATABASE) as conn:
        cursor = conn.execute(
            "UPDATE complaints SET status = ?, resolution_image = ? WHERE id = ?",
            ("Resolved", filename, complaint_id)
        )

        if cursor.rowcount == 0:
            return jsonify({"error": "Complaint not found"}), 404

    file.save(UPLOAD_FOLDER / filename)

    return jsonify({
        "message": "Complaint resolved",
        "complaint_id": complaint_id,
        "status": "Resolved",
        "resolution_image": filename
    })


# START SERVER - KEEP THIS AT THE VERY BOTTOM
init_db()

if __name__ == "__main__":
    app.run(debug=True, port=5000)
