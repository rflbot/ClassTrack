using System.Text.Json;
using ClassTrack.Web.Data;
using ClassTrack.Web.Models;
using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Web.Controllers
{
    [ApiController]
    [Route("api/sessions")]
    public class SessionsApiController : ControllerBase
    {
        private readonly ClassTrackRepository _repo;
        private readonly IWebHostEnvironment _env;

        public SessionsApiController(ClassTrackRepository repo, IWebHostEnvironment env)
        {
            _repo = repo;
            _env = env;
        }

        [HttpGet]
        public async Task<IActionResult> GetAll()
        {
            var sessions = await _repo.GetAllSessionsAsync();
            return Ok(sessions);
        }

        [HttpGet("{sessionId}/bundle")]
        public async Task<IActionResult> GetBundle(string sessionId)
        {
            var bundle = await _repo.GetSessionBundleAsync(sessionId);
            if (bundle == null) return NotFound(new { error = "Lecture session not found." });
            return Ok(bundle);
        }

        [HttpGet("{sessionId}/search")]
        public async Task<IActionResult> Search(string sessionId, [FromQuery] string q)
        {
            if (string.IsNullOrWhiteSpace(q) || q.Trim().Length < 2 || q.Trim().Length > 50)
                return BadRequest(new { error = "Search query must be between 2 and 50 characters." });

            var results = await _repo.SearchMultimodalAsync(sessionId, q.Trim());
            return Ok(results);
        }

        [HttpPost("upload")]
        public async Task<IActionResult> UploadSession(
            [FromForm] string sessionId,
            [FromForm] string courseCode,
            [FromForm] string? title,
            [FromForm] int durationSeconds,
            [FromForm] IFormFile audioFile,
            [FromForm] string markersJson,
            [FromForm] List<IFormFile>? markerImages)
        {
            if (string.IsNullOrWhiteSpace(courseCode) || courseCode.Trim().Length < 3 || courseCode.Trim().Length > 15)
                return BadRequest(new { error = "Course code must be between 3 and 15 characters." });

            if (audioFile == null || audioFile.Length == 0)
                return BadRequest(new { error = "Audio file is required." });

            var sessionFolder = Path.Combine(_env.WebRootPath, "uploads", "sessions", sessionId);
            Directory.CreateDirectory(sessionFolder);

            var audioExt = Path.GetExtension(audioFile.FileName);
            if (string.IsNullOrWhiteSpace(audioExt)) audioExt = ".webm";
            var audioFileName = $"lecture{audioExt}";
            var audioDiskPath = Path.Combine(sessionFolder, audioFileName);

            using (var stream = new FileStream(audioDiskPath, FileMode.Create))
            {
                await audioFile.CopyToAsync(stream);
            }

            var markersMeta = JsonSerializer.Deserialize<List<MarkerUploadDto>>(markersJson ?? "[]",
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new();

            var markerEntities = new List<SessionMarker>();
            if (markerImages != null)
            {
                for (int i = 0; i < markerImages.Count && i < markersMeta.Count; i++)
                {
                    var img = markerImages[i];
                    var meta = markersMeta[i];
                    var imgFileName = $"snap_{meta.TimestampOffset}_{meta.MarkerId}.jpg";
                    var imgDiskPath = Path.Combine(sessionFolder, imgFileName);

                    using var imgStream = new FileStream(imgDiskPath, FileMode.Create);
                    await img.CopyToAsync(imgStream);

                    markerEntities.Add(new SessionMarker
                    {
                        MarkerId = meta.MarkerId,
                        SessionId = sessionId,
                        TimestampOffset = meta.TimestampOffset,
                        ImagePath = $"/uploads/sessions/{sessionId}/{imgFileName}",
                        OcrExtractedText = null
                    });
                }
            }

            var session = new LectureSession
            {
                SessionId = sessionId,
                CourseCode = courseCode.Trim().ToUpperInvariant(),
                Title = string.IsNullOrWhiteSpace(title) ? null : title.Trim(),
                StartTime = DateTime.Now,
                DurationSeconds = Math.Clamp(durationSeconds, 0, 28800),
                AudioFilePath = $"/uploads/sessions/{sessionId}/{audioFileName}"
            };

            await _repo.SaveSessionWithMarkersAsync(session, markerEntities, new List<TranscriptSegment>());
            return Ok(new { sessionId = session.SessionId, markerCount = markerEntities.Count });
        }

        public class MarkerUploadDto
        {
            public string MarkerId { get; set; } = string.Empty;
            public int TimestampOffset { get; set; }
        }
    }
}