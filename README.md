# ClassTrack

**ClassTrack** is an ASP.NET Core MVC (.NET 10.0) multimodal study workspace designed for students to capture, organize, and review lectures, timestamped whiteboard snapshots, OCR text, and lab video demonstrations in one place.

---

## Key Features

- **User Accounts & Workspace Customization**
  - Custom ASP.NET Core Identity authentication (Register, Login, Logout) with PRG pattern and anti-forgery protection.
  - Persistent per-user preferences: **City Nights (Dark)** / **Clean Paper (Light)** theme, custom hex accent color, default media playback speed (`0.75x`–`2.0x`), and auto-OCR toggle.
- **Course Management (Async CRUD)**
  - Create, search, edit, and delete custom courses with color-coded badges and duplicate course-code validation.
  - Safe deletion detaches linked lectures and video clips without losing study media.
- **Lecture Capture Studio & Synchronized Player**
  - Record live lecture audio with real-time Web Speech API transcription and capture timestamped whiteboard snapshots via camera (with file-upload fallbacks for lab PCs).
  - Synchronized playback automatically switches whiteboard images as the audio progresses, with clickable timeline pins and adjustable playback speed.
  - Built-in **Tesseract.js OCR** extracts searchable text from whiteboard photos.
  - **Multimodal Search** queries across lecture titles, notes, audio transcripts, course codes, and whiteboard OCR text.
- **Dedicated Video Vault**
  - Separate collection for lab demos, derivations, and short study clips with in-browser camera/microphone recording, automatic thumbnail capture, and large video upload support (up to 2 GB).
- **Unified Study Dashboard**
  - Live counters for Courses, Lectures, Board Snapshots, and Video Clips, plus a unified Recent Study Activity feed powered by OOP polymorphism (`StudyRecord`).

---

## Architecture & Engineering Principles

- **Pattern:** ASP.NET Core MVC with dedicated ViewModels and Tag Helpers (`asp-for`).
- **Database:** Entity Framework Core (Code-First) with SQL Server (`ApplicationDbContext` + `IdentityDbContext<ApplicationUser>`).
- **SOLID / DIP:** Repository Pattern (`ICourseRepository`, `ILectureRepository`, `IVideoNoteRepository`) injected into controllers via constructor Dependency Injection.
- **OOP:** Abstract base class `StudyRecord` inherited by `Lecture` and `VideoNote` with polymorphic `RecordType` and shared duration formatting.
- **Security:** `[Authorize]`, `[ValidateAntiForgeryToken]`, per-user data isolation on all queries, and Data Annotations validation.
- **Testing:** Dedicated NUnit test project (`ClassTrack.Tests`) with **15 passing unit tests** following the Arrange–Act–Assert (AAA) pattern.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | ASP.NET Core MVC (.NET 10.0, C#) |
| **ORM & Database** | Entity Framework Core 10 (Code-First), Microsoft SQL Server |
| **Authentication** | ASP.NET Core Identity |
| **Frontend** | Razor Views, Bootstrap 5, Custom CSS Variables, Vanilla JS |
| **Browser APIs & OCR** | MediaRecorder API, Web Speech API, Tesseract.js v5 |
| **Unit Testing** | NUnit, EF Core InMemory Provider |

---

## Project Team
BSCS 2-2 — Polytechnic University of the Philippines (PUP) Manila

COMP 019 — Applications Development and Emerging Technologies

Rafael A. Basanta

Leahlynne P. Cabrillas

Dominic B. Catequista

David T. Justiniano

---

## Solution Structure

```text
ClassTrack/
├── ClassTrack/                  # Main ASP.NET Core MVC Web Application
│   ├── Controllers/             # Account, Courses, Home, Lectures, Videos
│   ├── Data/                    # ApplicationDbContext
│   ├── Migrations/              # EF Core Code-First migrations
│   ├── Models/                  # ApplicationUser, Course, StudyRecord, Lecture, BoardSnapshot, VideoNote
│   ├── Repositories/            # ICourseRepository, ILectureRepository, IVideoNoteRepository + implementations
│   ├── ViewModels/              # Form & Dashboard ViewModels with Data Annotations
│   ├── Views/                   # Razor Views (Bootstrap 5 + custom theme)
│   └── wwwroot/                 # Static assets (site.css, lecture-capture.js, lecture-player.js, video-capture.js)
└── ClassTrack.Tests/            # NUnit Test Suite (15 AAA unit tests)
    ├── StudyRecordAndValidationTests.cs
    ├── CourseRepositoryTests.cs
    └── CoursesControllerTests.cs
