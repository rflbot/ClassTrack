# ClassTrack: Lecture Audio & Board Capture

**ClassTrack** is a mobile-first Progressive Web App (PWA) backed by **ASP.NET Core 8.0 MVC** and **Microsoft SQL Server (MSSQL)**. It solves the disconnect between lecture audio recordings and whiteboard photo galleries by running continuous background audio capture alongside an on-demand camera shutter that anchors every board snapshot to the exact elapsed second of the lecture.

## Core Features
- **Synchronized In-Lecture Capture (`UC-01`):** Continuous 64 kbps mono audio recording + 1080p JPEG board snapshots (`<= 500ms` shutter latency) with crash-resilient `IndexedDB` journaling.
- **Synchronized Playback & Visual Scrubbing (`UC-02`):** Interactive timeline pins with `<= 200ms` seek latency, automated active whiteboard switching, and pitch-preserved playback speeds (`0.75x` – `2.0x`).
- **Multimodal Keyword Search (`UC-03`):** Asynchronous OCR (`Tesseract.js`) + Speech-to-Text indexing with unified case-insensitive MSSQL search (`<= 1.0s`).
- **Study Deck Export:** On-demand Markdown (`.md`) and PDF (`.pdf`) lecture summaries.

## Tech Stack
- **Backend:** C# ASP.NET Core 8.0 MVC, Dapper, `Microsoft.Data.SqlClient`
- **Database:** Microsoft SQL Server Express (`ClassTrackDB` — Stored Procedures, `CHECK` constraints, non-clustered indexes)
- **Frontend:** Responsive Mobile-First PWA, HTML5 MediaRecorder & Canvas API, `IndexedDB`, Vanilla JS

## Quick Local Setup
1. Execute `Database/01_CreateSchema.sql` in **SQL Server Management Studio (SSMS)** to create `ClassTrackDB`, tables, indexes, and stored procedures.
2. Update the `DefaultConnection` string in `ClassTrack.Web/appsettings.json` to match your local SQL Server instance (default: `localhost\SQLEXPRESS`).
3. Open `ClassTrack.sln` in **Visual Studio 2022** and run with the **HTTPS** profile (`F5`).

## Project Team
- Rafael A. Basanta
- Leahlynne P. Cabrillas
- Dominic B. Catequista
- David T. Justiniano
