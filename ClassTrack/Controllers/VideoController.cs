using System.Security.Claims;
using ClassTrack.Models;
using ClassTrack.Repositories;
using ClassTrack.ViewModels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Controllers
{
    [Authorize]
    public class VideosController : Controller
    {
        private readonly IVideoNoteRepository _videoRepo;
        private readonly ICourseRepository _courseRepo;
        private readonly IWebHostEnvironment _env;
        private readonly UserManager<ApplicationUser> _userManager;

        private static readonly HashSet<string> AllowedVideoExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".mp4", ".webm", ".mov", ".mkv", ".ogg", ".m4v"
        };

        public VideosController(
            IVideoNoteRepository videoRepo,
            ICourseRepository courseRepo,
            IWebHostEnvironment env,
            UserManager<ApplicationUser> userManager)
        {
            _videoRepo = videoRepo;
            _courseRepo = courseRepo;
            _env = env;
            _userManager = userManager;
        }

        private string GetCurrentUserId() =>
            User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;

        private void DeletePhysicalFile(string? relativePath)
        {
            if (string.IsNullOrWhiteSpace(relativePath)) return;

            var trimmed = relativePath.TrimStart('~', '/').Replace('/', Path.DirectorySeparatorChar);
            var fullPath = Path.Combine(_env.WebRootPath, trimmed);
            if (System.IO.File.Exists(fullPath))
            {
                try { System.IO.File.Delete(fullPath); } catch { }
            }
        }

        // GET: /Videos
        public async Task<IActionResult> Index(string? search = null, int? courseId = null)
        {
            var userId = GetCurrentUserId();
            var videos = await _videoRepo.GetAllByUserAsync(userId, search, courseId);
            var courses = await _courseRepo.GetAllByUserAsync(userId);

            ViewBag.Courses = courses;
            ViewBag.Search = search;
            ViewBag.SelectedCourseId = courseId;

            return View(videos);
        }

        // GET: /Videos/Record
        public async Task<IActionResult> Record()
        {
            var userId = GetCurrentUserId();
            ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);
            return View();
        }

        // POST: /Videos/UploadChunk — Accepts 4 MB chunks so large videos bypass Dev Tunnels nginx 413 limits
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UploadChunk(
            [FromForm] string uploadId,
            [FromForm] int chunkIndex,
            [FromForm] IFormFile? chunk)
        {
            if (!Guid.TryParse(uploadId, out var safeGuid) || chunk == null || chunk.Length == 0)
            {
                return BadRequest(new { error = "Invalid upload chunk." });
            }

            var uploadsFolder = Path.Combine(_env.WebRootPath, "uploads", "videos");
            Directory.CreateDirectory(uploadsFolder);

            var partPath = Path.Combine(uploadsFolder, $"_tmp_{safeGuid:N}.part");
            var mode = chunkIndex == 0 ? FileMode.Create : FileMode.Append;

            await using (var stream = new FileStream(partPath, mode, FileAccess.Write, FileShare.None))
            {
                await chunk.CopyToAsync(stream);
            }

            return Json(new { success = true, chunkIndex });
        }

        // POST: /Videos/Record
        [HttpPost]
        [ValidateAntiForgeryToken]
        [RequestSizeLimit(2_147_483_648)]
        [RequestFormLimits(MultipartBodyLengthLimit = 2_147_483_648)]
        public async Task<IActionResult> Record(
            string title,
            int? courseId,
            string? notes,
            string? transcriptText,
            int durationSeconds,
            IFormFile? videoFile,
            IFormFile? thumbnailFile,
            string? chunkUploadId = null,
            string? originalFileName = null)
        {
            var userId = GetCurrentUserId();
            var isAjax = string.Equals(Request.Headers.XRequestedWith, "XMLHttpRequest", StringComparison.OrdinalIgnoreCase);

            if (string.IsNullOrWhiteSpace(title))
            {
                if (isAjax) return BadRequest(new { error = "Please enter a video title." });
                TempData["Error"] = "Please enter a video title.";
                ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);
                return View();
            }

            var uploadsFolder = Path.Combine(_env.WebRootPath, "uploads", "videos");
            Directory.CreateDirectory(uploadsFolder);

            var fileGuid = Guid.NewGuid().ToString("N");
            string videoFileName;

            if (!string.IsNullOrWhiteSpace(chunkUploadId) && Guid.TryParse(chunkUploadId, out var safeGuid))
            {
                var partPath = Path.Combine(uploadsFolder, $"_tmp_{safeGuid:N}.part");
                if (!System.IO.File.Exists(partPath))
                {
                    if (isAjax) return BadRequest(new { error = "Uploaded video chunks were not found. Please retry." });
                    TempData["Error"] = "Uploaded video chunks were not found. Please retry.";
                    ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);
                    return View();
                }

                var ext = Path.GetExtension(originalFileName ?? "");
                if (string.IsNullOrWhiteSpace(ext) || !AllowedVideoExtensions.Contains(ext))
                {
                    ext = ".mp4";
                }

                videoFileName = $"{fileGuid}{ext}";
                var videoFullPath = Path.Combine(uploadsFolder, videoFileName);
                System.IO.File.Move(partPath, videoFullPath, overwrite: true);
            }
            else if (videoFile != null && videoFile.Length > 0)
            {
                var ext = Path.GetExtension(videoFile.FileName);
                if (string.IsNullOrWhiteSpace(ext) || !AllowedVideoExtensions.Contains(ext))
                {
                    ext = videoFile.ContentType.Contains("mp4", StringComparison.OrdinalIgnoreCase) ? ".mp4" : ".webm";
                }

                videoFileName = $"{fileGuid}{ext}";
                var videoFullPath = Path.Combine(uploadsFolder, videoFileName);
                await using (var stream = new FileStream(videoFullPath, FileMode.Create))
                {
                    await videoFile.CopyToAsync(stream);
                }
            }
            else
            {
                if (isAjax) return BadRequest(new { error = "Please record or select a video file first." });
                TempData["Error"] = "Please record or select a video file first.";
                ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);
                return View();
            }

            if (courseId.HasValue)
            {
                var ownedCourse = await _courseRepo.GetByIdAsync(courseId.Value, userId);
                if (ownedCourse == null) courseId = null;
            }

            string? thumbnailRelativePath = null;
            if (thumbnailFile != null && thumbnailFile.Length > 0)
            {
                var thumbFileName = $"{fileGuid}_thumb.jpg";
                var thumbFullPath = Path.Combine(uploadsFolder, thumbFileName);
                await using (var thumbStream = new FileStream(thumbFullPath, FileMode.Create))
                {
                    await thumbnailFile.CopyToAsync(thumbStream);
                }
                thumbnailRelativePath = $"/uploads/videos/{thumbFileName}";
            }

            var videoNote = new VideoNote
            {
                UserId = userId,
                CourseId = courseId,
                Title = title.Trim(),
                Notes = string.IsNullOrWhiteSpace(notes) ? null : notes.Trim(),
                TranscriptText = string.IsNullOrWhiteSpace(transcriptText) ? null : transcriptText.Trim(),
                DurationSeconds = Math.Max(0, durationSeconds),
                VideoPath = $"/uploads/videos/{videoFileName}",
                ThumbnailPath = thumbnailRelativePath,
                CreatedAt = DateTime.Now
            };

            await _videoRepo.AddAsync(videoNote);
            TempData["Success"] = "Video clip saved to Video Vault.";

            var watchUrl = Url.Action(nameof(Watch), new { id = videoNote.Id }) ?? "/Videos";
            if (isAjax)
            {
                return Json(new { success = true, redirectUrl = watchUrl });
            }

            return RedirectToAction(nameof(Watch), new { id = videoNote.Id });
        }

        // GET: /Videos/Watch/5
        public async Task<IActionResult> Watch(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            var user = await _userManager.GetUserAsync(User);
            ViewBag.DefaultPlaybackSpeed = user?.DefaultPlaybackSpeed ?? 1.0;

            return View(video);
        }

        // GET: /Videos/Stream/5
        [HttpGet]
        public async Task<IActionResult> Stream(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null || string.IsNullOrWhiteSpace(video.VideoPath)) return NotFound();

            var trimmed = video.VideoPath.TrimStart('~', '/').Replace('/', Path.DirectorySeparatorChar);
            var fullPath = Path.Combine(_env.WebRootPath, trimmed);
            if (!System.IO.File.Exists(fullPath)) return NotFound();

            var ext = Path.GetExtension(fullPath).ToLowerInvariant();
            var contentType = ext switch
            {
                ".mp4" or ".m4v" => "video/mp4",
                ".webm" => "video/webm",
                ".mov" => "video/quicktime",
                ".ogg" => "video/ogg",
                ".mkv" => "video/x-matroska",
                _ => "application/octet-stream"
            };

            Response.Headers.CacheControl = "private, max-age=86400";
            return PhysicalFile(fullPath, contentType, enableRangeProcessing: true);
        }

        // POST: /Videos/UpdateTranscript
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateTranscript(int id, string? transcriptText)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            video.TranscriptText = string.IsNullOrWhiteSpace(transcriptText) ? null : transcriptText.Trim();
            await _videoRepo.UpdateAsync(video);

            return Json(new { success = true });
        }

        // POST: /Videos/TogglePin/5
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> TogglePin(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            video.IsPinned = !video.IsPinned;
            await _videoRepo.UpdateAsync(video);

            return RedirectToAction(nameof(Index));
        }

        // GET: /Videos/Edit/5
        public async Task<IActionResult> Edit(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);

            var vm = new VideoNoteEditViewModel
            {
                Id = video.Id,
                Title = video.Title,
                CourseId = video.CourseId,
                Notes = video.Notes,
                TranscriptText = video.TranscriptText,
                IsPinned = video.IsPinned
            };

            return View(vm);
        }

        // POST: /Videos/Edit/5
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Edit(int id, VideoNoteEditViewModel model)
        {
            if (id != model.Id) return NotFound();

            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            if (!ModelState.IsValid)
            {
                ViewBag.Courses = await _courseRepo.GetAllByUserAsync(userId);
                return View(model);
            }

            if (model.CourseId.HasValue)
            {
                var ownedCourse = await _courseRepo.GetByIdAsync(model.CourseId.Value, userId);
                if (ownedCourse == null) model.CourseId = null;
            }

            video.Title = model.Title.Trim();
            video.CourseId = model.CourseId;
            video.Notes = string.IsNullOrWhiteSpace(model.Notes) ? null : model.Notes.Trim();
            video.TranscriptText = string.IsNullOrWhiteSpace(model.TranscriptText) ? null : model.TranscriptText.Trim();
            video.IsPinned = model.IsPinned;

            await _videoRepo.UpdateAsync(video);
            TempData["Success"] = "Video details updated.";
            return RedirectToAction(nameof(Watch), new { id = video.Id });
        }

        // GET: /Videos/Delete/5
        public async Task<IActionResult> Delete(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            return View(video);
        }

        // POST: /Videos/Delete/5
        [HttpPost, ActionName("Delete")]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteConfirmed(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null) return NotFound();

            DeletePhysicalFile(video.VideoPath);
            DeletePhysicalFile(video.ThumbnailPath);

            await _videoRepo.DeleteAsync(video);
            TempData["Success"] = "Video clip deleted.";
            return RedirectToAction(nameof(Index));
        }
    }
}