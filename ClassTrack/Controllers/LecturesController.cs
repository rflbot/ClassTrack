using System.Security.Claims;
using ClassTrack.Models;
using ClassTrack.Repositories;
using ClassTrack.ViewModels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Rendering;

namespace ClassTrack.Controllers
{
    [Authorize]
    public class LecturesController : Controller
    {
        private readonly ILectureRepository _lectureRepo;
        private readonly ICourseRepository _courseRepo;
        private readonly UserManager<ApplicationUser> _userManager;
        private readonly IWebHostEnvironment _env;

        private static readonly string[] AllowedAudioExts = { ".webm", ".mp3", ".wav", ".m4a", ".ogg" };
        private static readonly string[] AllowedImageExts = { ".jpg", ".jpeg", ".png", ".webp" };

        public LecturesController(
            ILectureRepository lectureRepo,
            ICourseRepository courseRepo,
            UserManager<ApplicationUser> userManager,
            IWebHostEnvironment env)
        {
            _lectureRepo = lectureRepo;
            _courseRepo = courseRepo;
            _userManager = userManager;
            _env = env;
        }

        private string GetCurrentUserId() =>
            User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;

        private async Task<List<SelectListItem>> GetCourseSelectListAsync(string userId, int? selectedId = null)
        {
            var courses = await _courseRepo.GetAllByUserAsync(userId);
            return courses.Select(c => new SelectListItem
            {
                Value = c.Id.ToString(),
                Text = $"{c.Code} — {c.Title}",
                Selected = selectedId.HasValue && c.Id == selectedId.Value
            }).ToList();
        }

        // READ: Lecture Library + Multimodal Search
        [HttpGet]
        public async Task<IActionResult> Index(string? search, int? courseId)
        {
            var userId = GetCurrentUserId();
            var lectures = await _lectureRepo.GetAllByUserAsync(userId, search, courseId);

            ViewData["Search"] = search;
            ViewData["CourseId"] = courseId;
            ViewBag.Courses = await GetCourseSelectListAsync(userId, courseId);

            return View(lectures);
        }

        // CREATE (GET): Live Capture Studio
        [HttpGet]
        public async Task<IActionResult> Capture()
        {
            var userId = GetCurrentUserId();
            ViewBag.Courses = await GetCourseSelectListAsync(userId);
            return View();
        }

        // POST: /Lectures/UploadAudioChunk — 4 MB chunked upload to bypass Dev Tunnels 413 limits
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UploadAudioChunk(
            [FromForm] string uploadId,
            [FromForm] int chunkIndex,
            [FromForm] IFormFile? chunk)
        {
            if (!Guid.TryParse(uploadId, out var safeGuid) || chunk == null || chunk.Length == 0)
            {
                return BadRequest(new { error = "Invalid audio chunk." });
            }

            var userId = GetCurrentUserId();
            var tempDir = Path.Combine(_env.WebRootPath, "uploads", userId, "lectures", "_chunks");
            Directory.CreateDirectory(tempDir);

            var partPath = Path.Combine(tempDir, $"{safeGuid:N}.part");
            var mode = chunkIndex == 0 ? FileMode.Create : FileMode.Append;

            await using (var stream = new FileStream(partPath, mode, FileAccess.Write, FileShare.None))
            {
                await chunk.CopyToAsync(stream);
            }

            return Json(new { success = true, chunkIndex });
        }

        // CREATE (POST): Save Recorded/Uploaded Lecture + Timestamped Board Snapshots
        [HttpPost]
        [ValidateAntiForgeryToken]
        [RequestSizeLimit(524_288_000)]
        [RequestFormLimits(MultipartBodyLengthLimit = 524_288_000)]
        public async Task<IActionResult> SaveCapture(
            [FromForm] string title,
            [FromForm] int? courseId,
            [FromForm] int durationSeconds,
            [FromForm] string? notes,
            [FromForm] string? transcriptText,
            [FromForm] IFormFile? audioFile,
            [FromForm] List<IFormFile>? snapshotImages,
            [FromForm] List<int>? snapshotTimestamps,
            [FromForm] List<string>? snapshotCaptions,
            [FromForm] string? audioChunkUploadId = null,
            [FromForm] string? audioOriginalFileName = null)
        {
            if (string.IsNullOrWhiteSpace(title))
                return BadRequest(new { error = "Lecture title is required." });

            var userId = GetCurrentUserId();

            if (courseId.HasValue)
            {
                var ownedCourse = await _courseRepo.GetByIdAsync(courseId.Value, userId);
                if (ownedCourse == null) courseId = null;
            }

            var sessionFolder = Guid.NewGuid().ToString("N");
            var relativeBase = $"/uploads/{userId}/lectures/{sessionFolder}";
            var physicalBase = Path.Combine(_env.WebRootPath, "uploads", userId, "lectures", sessionFolder);
            Directory.CreateDirectory(physicalBase);

            string? savedAudioPath = null;
            if (!string.IsNullOrWhiteSpace(audioChunkUploadId) && Guid.TryParse(audioChunkUploadId, out var safeGuid))
            {
                var partPath = Path.Combine(_env.WebRootPath, "uploads", userId, "lectures", "_chunks", $"{safeGuid:N}.part");
                if (System.IO.File.Exists(partPath))
                {
                    var ext = Path.GetExtension(audioOriginalFileName ?? "").ToLowerInvariant();
                    if (!AllowedAudioExts.Contains(ext)) ext = ".mp3";

                    var audioFileName = $"audio{ext}";
                    var fullAudioPath = Path.Combine(physicalBase, audioFileName);
                    System.IO.File.Move(partPath, fullAudioPath, overwrite: true);
                    savedAudioPath = $"{relativeBase}/{audioFileName}";
                }
            }
            else if (audioFile != null && audioFile.Length > 0)
            {
                var ext = Path.GetExtension(audioFile.FileName).ToLowerInvariant();
                if (!AllowedAudioExts.Contains(ext)) ext = ".webm";

                var audioFileName = $"audio{ext}";
                var fullAudioPath = Path.Combine(physicalBase, audioFileName);
                using (var stream = new FileStream(fullAudioPath, FileMode.Create))
                {
                    await audioFile.CopyToAsync(stream);
                }
                savedAudioPath = $"{relativeBase}/{audioFileName}";
            }

            var lecture = new Lecture
            {
                Title = title.Trim(),
                CourseId = courseId,
                DurationSeconds = Math.Max(0, durationSeconds),
                Notes = notes?.Trim(),
                TranscriptText = transcriptText?.Trim(),
                AudioPath = savedAudioPath,
                UserId = userId,
                CreatedAt = DateTime.UtcNow
            };

            if (snapshotImages != null && snapshotImages.Count > 0)
            {
                for (int i = 0; i < snapshotImages.Count; i++)
                {
                    var img = snapshotImages[i];
                    if (img.Length == 0) continue;

                    var ext = Path.GetExtension(img.FileName).ToLowerInvariant();
                    if (!AllowedImageExts.Contains(ext)) ext = ".jpg";

                    var imgFileName = $"snap_{i + 1}_{Guid.NewGuid().ToString("N")[..6]}{ext}";
                    var fullImgPath = Path.Combine(physicalBase, imgFileName);
                    using (var stream = new FileStream(fullImgPath, FileMode.Create))
                    {
                        await img.CopyToAsync(stream);
                    }

                    var ts = (snapshotTimestamps != null && i < snapshotTimestamps.Count)
                        ? Math.Max(0, snapshotTimestamps[i])
                        : 0;
                    var cap = (snapshotCaptions != null && i < snapshotCaptions.Count)
                        ? snapshotCaptions[i]?.Trim()
                        : null;

                    lecture.Snapshots.Add(new BoardSnapshot
                    {
                        ImagePath = $"{relativeBase}/{imgFileName}",
                        TimestampSeconds = ts,
                        Caption = string.IsNullOrWhiteSpace(cap) ? $"Board Snapshot #{i + 1}" : cap
                    });
                }
            }

            await _lectureRepo.AddAsync(lecture);
            TempData["Success"] = $"Lecture '{lecture.Title}' saved with {lecture.Snapshots.Count} board snapshot(s).";

            return Ok(new
            {
                id = lecture.Id,
                redirectUrl = Url.Action(nameof(Player), new { id = lecture.Id })
            });
        }

        // READ (Details): Synchronized Audio & Whiteboard Player
        [HttpGet]
        public async Task<IActionResult> Player(int id)
        {
            var userId = GetCurrentUserId();
            var lecture = await _lectureRepo.GetByIdAsync(id, userId, includeSnapshots: true);
            if (lecture == null)
                return NotFound();

            var user = await _userManager.GetUserAsync(User);
            ViewData["DefaultPlaybackSpeed"] = user?.DefaultPlaybackSpeed ?? 1.0;
            ViewData["AutoRunOcr"] = user?.AutoRunOcr ?? false;

            return View(lecture);
        }

        // STREAM: Fast HTTP 206 Range Audio Streaming
        [HttpGet]
        public async Task<IActionResult> StreamAudio(int id)
        {
            var userId = GetCurrentUserId();
            var lecture = await _lectureRepo.GetByIdAsync(id, userId, includeSnapshots: false);
            if (lecture == null || string.IsNullOrWhiteSpace(lecture.AudioPath))
                return NotFound();

            var trimmed = lecture.AudioPath.TrimStart('~', '/').Replace('/', Path.DirectorySeparatorChar);
            var fullPath = Path.Combine(_env.WebRootPath, trimmed);
            if (!System.IO.File.Exists(fullPath))
                return NotFound();

            var ext = Path.GetExtension(fullPath).ToLowerInvariant();
            var contentType = ext switch
            {
                ".mp3" => "audio/mpeg",
                ".wav" => "audio/wav",
                ".m4a" => "audio/mp4",
                ".ogg" => "audio/ogg",
                ".webm" => "audio/webm",
                _ => "application/octet-stream"
            };

            Response.Headers.CacheControl = "private, max-age=86400";
            return PhysicalFile(fullPath, contentType, enableRangeProcessing: true);
        }

        // UPDATE: Save Transcript inline from Lecture Player
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateTranscript([FromForm] int id, [FromForm] string? transcriptText)
        {
            var userId = GetCurrentUserId();
            var lecture = await _lectureRepo.GetByIdAsync(id, userId, includeSnapshots: false);
            if (lecture == null)
                return NotFound(new { error = "Lecture not found." });

            lecture.TranscriptText = string.IsNullOrWhiteSpace(transcriptText) ? null : transcriptText.Trim();
            await _lectureRepo.UpdateAsync(lecture);

            return Json(new { success = true });
        }

        // UPDATE: Save OCR Text or Caption for a Board Snapshot
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateSnapshotNotes(
            [FromForm] int snapshotId,
            [FromForm] string? caption,
            [FromForm] string? ocrText)
        {
            var snapshot = await _lectureRepo.GetSnapshotByIdAsync(snapshotId, GetCurrentUserId());
            if (snapshot == null)
                return NotFound(new { error = "Snapshot not found." });

            snapshot.Caption = caption?.Trim();
            snapshot.OcrText = ocrText?.Trim();
            await _lectureRepo.UpdateSnapshotAsync(snapshot);

            return Ok(new { success = true, caption = snapshot.Caption, ocrText = snapshot.OcrText });
        }

        // UPDATE: Add an extra board snapshot directly from the Player
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> AddSnapshot(
            [FromForm] int lectureId,
            [FromForm] int timestampSeconds,
            [FromForm] string? caption,
            [FromForm] IFormFile imageFile)
        {
            var userId = GetCurrentUserId();
            var lecture = await _lectureRepo.GetByIdAsync(lectureId, userId, includeSnapshots: false);
            if (lecture == null)
                return NotFound();

            if (imageFile == null || imageFile.Length == 0)
            {
                TempData["Error"] = "Please select an image file.";
                return RedirectToAction(nameof(Player), new { id = lectureId });
            }

            var ext = Path.GetExtension(imageFile.FileName).ToLowerInvariant();
            if (!AllowedImageExts.Contains(ext)) ext = ".jpg";

            var folder = $"manual_{lectureId}";
            var physicalDir = Path.Combine(_env.WebRootPath, "uploads", userId, "lectures", folder);
            Directory.CreateDirectory(physicalDir);

            var fileName = $"snap_{Guid.NewGuid().ToString("N")[..8]}{ext}";
            using (var stream = new FileStream(Path.Combine(physicalDir, fileName), FileMode.Create))
            {
                await imageFile.CopyToAsync(stream);
            }

            var snapshot = new BoardSnapshot
            {
                LectureId = lectureId,
                ImagePath = $"/uploads/{userId}/lectures/{folder}/{fileName}",
                TimestampSeconds = Math.Max(0, timestampSeconds),
                Caption = string.IsNullOrWhiteSpace(caption) ? "Uploaded Board Photo" : caption.Trim()
            };

            await _lectureRepo.AddSnapshotAsync(snapshot);
            TempData["Success"] = "Board snapshot added to timeline.";
            return RedirectToAction(nameof(Player), new { id = lectureId });
        }

        // DELETE Snapshot
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteSnapshot(int snapshotId, int lectureId)
        {
            var snapshot = await _lectureRepo.GetSnapshotByIdAsync(snapshotId, GetCurrentUserId());
            if (snapshot != null)
            {
                DeletePhysicalFile(snapshot.ImagePath);
                await _lectureRepo.DeleteSnapshotAsync(snapshot);
                TempData["Success"] = "Board snapshot removed.";
            }

            return RedirectToAction(nameof(Player), new { id = lectureId });
        }

        // UPDATE: Pin / Unpin Lecture
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> TogglePin(int id)
        {
            var lecture = await _lectureRepo.GetByIdAsync(id, GetCurrentUserId(), includeSnapshots: false);
            if (lecture == null)
                return NotFound();

            lecture.IsPinned = !lecture.IsPinned;
            await _lectureRepo.UpdateAsync(lecture);

            TempData["Success"] = lecture.IsPinned ? "Lecture pinned to top." : "Lecture unpinned.";
            return RedirectToAction(nameof(Index));
        }

        // UPDATE (GET): Edit Lecture Metadata & Notes
        [HttpGet]
        public async Task<IActionResult> Edit(int id)
        {
            var userId = GetCurrentUserId();
            var lecture = await _lectureRepo.GetByIdAsync(id, userId, includeSnapshots: false);
            if (lecture == null)
                return NotFound();

            var model = new LectureEditViewModel
            {
                Id = lecture.Id,
                Title = lecture.Title,
                CourseId = lecture.CourseId,
                Notes = lecture.Notes,
                TranscriptText = lecture.TranscriptText,
                IsPinned = lecture.IsPinned,
                Courses = await GetCourseSelectListAsync(userId, lecture.CourseId)
            };

            return View(model);
        }

        // UPDATE (POST): Save Lecture Edits (PRG)
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Edit(int id, LectureEditViewModel model)
        {
            if (id != model.Id)
                return BadRequest();

            var userId = GetCurrentUserId();
            if (!ModelState.IsValid)
            {
                model.Courses = await GetCourseSelectListAsync(userId, model.CourseId);
                return View(model);
            }

            var lecture = await _lectureRepo.GetByIdAsync(id, userId, includeSnapshots: false);
            if (lecture == null)
                return NotFound();

            lecture.Title = model.Title.Trim();
            lecture.CourseId = model.CourseId;
            lecture.Notes = model.Notes?.Trim();
            lecture.TranscriptText = model.TranscriptText?.Trim();
            lecture.IsPinned = model.IsPinned;

            await _lectureRepo.UpdateAsync(lecture);
            TempData["Success"] = $"Lecture '{lecture.Title}' updated.";
            return RedirectToAction(nameof(Player), new { id = lecture.Id });
        }

        // DELETE (GET Confirmation)
        [HttpGet]
        public async Task<IActionResult> Delete(int id)
        {
            var lecture = await _lectureRepo.GetByIdAsync(id, GetCurrentUserId(), includeSnapshots: true);
            if (lecture == null)
                return NotFound();

            return View(lecture);
        }

        // DELETE (POST Confirmed)
        [HttpPost, ActionName("Delete")]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteConfirmed(int id)
        {
            var lecture = await _lectureRepo.GetByIdAsync(id, GetCurrentUserId(), includeSnapshots: true);
            if (lecture == null)
                return NotFound();

            var title = lecture.Title;

            if (!string.IsNullOrEmpty(lecture.AudioPath))
                DeletePhysicalFile(lecture.AudioPath);

            foreach (var snap in lecture.Snapshots)
                DeletePhysicalFile(snap.ImagePath);

            await _lectureRepo.DeleteAsync(lecture);
            TempData["Success"] = $"Lecture '{title}' deleted.";
            return RedirectToAction(nameof(Index));
        }

        private void DeletePhysicalFile(string relativeWebPath)
        {
            try
            {
                var trimmed = relativeWebPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                var fullPath = Path.Combine(_env.WebRootPath, trimmed);
                if (System.IO.File.Exists(fullPath))
                {
                    System.IO.File.Delete(fullPath);
                }
            }
            catch
            {
                // Ignore IO lock errors so database deletion still succeeds cleanly
            }
        }
    }
}