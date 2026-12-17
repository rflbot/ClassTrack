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
    public class VideosController : Controller
    {
        private readonly IVideoNoteRepository _videoRepo;
        private readonly ICourseRepository _courseRepo;
        private readonly UserManager<ApplicationUser> _userManager;
        private readonly IWebHostEnvironment _env;

        private static readonly string[] AllowedVideoExts = { ".webm", ".mp4", ".mov", ".mkv" };

        public VideosController(
            IVideoNoteRepository videoRepo,
            ICourseRepository courseRepo,
            UserManager<ApplicationUser> userManager,
            IWebHostEnvironment env)
        {
            _videoRepo = videoRepo;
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

        // READ: Video Vault Gallery
        [HttpGet]
        public async Task<IActionResult> Index(string? search, int? courseId)
        {
            var userId = GetCurrentUserId();
            var videos = await _videoRepo.GetAllByUserAsync(userId, search, courseId);

            ViewData["Search"] = search;
            ViewData["CourseId"] = courseId;
            ViewBag.Courses = await GetCourseSelectListAsync(userId, courseId);

            return View(videos);
        }

        // CREATE (GET): Video Recording & Upload Studio
        [HttpGet]
        public async Task<IActionResult> Record()
        {
            ViewBag.Courses = await GetCourseSelectListAsync(GetCurrentUserId());
            return View();
        }

        // CREATE (POST): Save Recorded/Uploaded Video + Optional Thumbnail
        [HttpPost]
        [ValidateAntiForgeryToken]
        [RequestSizeLimit(2_147_483_648L)]
        [RequestFormLimits(MultipartBodyLengthLimit = 2_147_483_648L)]
        public async Task<IActionResult> SaveRecording(
            [FromForm] string title,
            [FromForm] int? courseId,
            [FromForm] int durationSeconds,
            [FromForm] string? notes,
            [FromForm] IFormFile? videoFile,
            [FromForm] IFormFile? thumbnailFile)
        {
            if (string.IsNullOrWhiteSpace(title))
                return BadRequest(new { error = "Video title is required." });

            if (videoFile == null || videoFile.Length == 0)
                return BadRequest(new { error = "Please record a video or upload a video file first." });

            var userId = GetCurrentUserId();

            if (courseId.HasValue)
            {
                var ownedCourse = await _courseRepo.GetByIdAsync(courseId.Value, userId);
                if (ownedCourse == null) courseId = null;
            }

            var folderId = Guid.NewGuid().ToString("N");
            var relativeBase = $"/uploads/{userId}/videos/{folderId}";
            var physicalBase = Path.Combine(_env.WebRootPath, "uploads", userId, "videos", folderId);
            Directory.CreateDirectory(physicalBase);

            var ext = Path.GetExtension(videoFile.FileName).ToLowerInvariant();
            if (!AllowedVideoExts.Contains(ext)) ext = ".webm";

            var videoFileName = $"clip{ext}";
            using (var stream = new FileStream(Path.Combine(physicalBase, videoFileName), FileMode.Create))
            {
                await videoFile.CopyToAsync(stream);
            }

            string? savedThumbPath = null;
            if (thumbnailFile != null && thumbnailFile.Length > 0)
            {
                var thumbName = "thumb.jpg";
                using (var stream = new FileStream(Path.Combine(physicalBase, thumbName), FileMode.Create))
                {
                    await thumbnailFile.CopyToAsync(stream);
                }
                savedThumbPath = $"{relativeBase}/{thumbName}";
            }

            var videoNote = new VideoNote
            {
                Title = title.Trim(),
                CourseId = courseId,
                DurationSeconds = Math.Max(0, durationSeconds),
                Notes = notes?.Trim(),
                VideoPath = $"{relativeBase}/{videoFileName}",
                ThumbnailPath = savedThumbPath,
                UserId = userId,
                CreatedAt = DateTime.UtcNow
            };

            await _videoRepo.AddAsync(videoNote);
            TempData["Success"] = $"Video clip '{videoNote.Title}' saved to your Video Vault.";

            return Ok(new
            {
                id = videoNote.Id,
                redirectUrl = Url.Action(nameof(Watch), new { id = videoNote.Id })
            });
        }

        // READ (Details): Video Player
        [HttpGet]
        public async Task<IActionResult> Watch(int id)
        {
            var video = await _videoRepo.GetByIdAsync(id, GetCurrentUserId());
            if (video == null)
                return NotFound();

            var user = await _userManager.GetUserAsync(User);
            ViewData["DefaultPlaybackSpeed"] = user?.DefaultPlaybackSpeed ?? 1.0;

            return View(video);
        }

        // UPDATE: Toggle Pin
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> TogglePin(int id)
        {
            var video = await _videoRepo.GetByIdAsync(id, GetCurrentUserId());
            if (video == null)
                return NotFound();

            video.IsPinned = !video.IsPinned;
            await _videoRepo.UpdateAsync(video);

            TempData["Success"] = video.IsPinned ? "Video pinned to top." : "Video unpinned.";
            return RedirectToAction(nameof(Index));
        }

        // UPDATE (GET)
        [HttpGet]
        public async Task<IActionResult> Edit(int id)
        {
            var userId = GetCurrentUserId();
            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null)
                return NotFound();

            var model = new VideoNoteEditViewModel
            {
                Id = video.Id,
                Title = video.Title,
                CourseId = video.CourseId,
                Notes = video.Notes,
                IsPinned = video.IsPinned,
                Courses = await GetCourseSelectListAsync(userId, video.CourseId)
            };

            return View(model);
        }

        // UPDATE (POST)
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Edit(int id, VideoNoteEditViewModel model)
        {
            if (id != model.Id)
                return BadRequest();

            var userId = GetCurrentUserId();
            if (!ModelState.IsValid)
            {
                model.Courses = await GetCourseSelectListAsync(userId, model.CourseId);
                return View(model);
            }

            var video = await _videoRepo.GetByIdAsync(id, userId);
            if (video == null)
                return NotFound();

            video.Title = model.Title.Trim();
            video.CourseId = model.CourseId;
            video.Notes = model.Notes?.Trim();
            video.IsPinned = model.IsPinned;

            await _videoRepo.UpdateAsync(video);
            TempData["Success"] = $"Video '{video.Title}' updated.";
            return RedirectToAction(nameof(Watch), new { id = video.Id }); // PRG
        }

        // DELETE (GET Confirmation)
        [HttpGet]
        public async Task<IActionResult> Delete(int id)
        {
            var video = await _videoRepo.GetByIdAsync(id, GetCurrentUserId());
            if (video == null)
                return NotFound();

            return View(video);
        }

        // DELETE (POST Confirmed)
        [HttpPost, ActionName("Delete")]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteConfirmed(int id)
        {
            var video = await _videoRepo.GetByIdAsync(id, GetCurrentUserId());
            if (video == null)
                return NotFound();

            var title = video.Title;
            DeletePhysicalFile(video.VideoPath);
            if (!string.IsNullOrEmpty(video.ThumbnailPath))
                DeletePhysicalFile(video.ThumbnailPath);

            await _videoRepo.DeleteAsync(video);
            TempData["Success"] = $"Video '{title}' deleted.";
            return RedirectToAction(nameof(Index)); // PRG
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
                // Ignore IO lock errors so database cleanup completes cleanly
            }
        }
    }
}