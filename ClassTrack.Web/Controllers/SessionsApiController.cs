using System.Text;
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

        [HttpPut("markers/{markerId}/ocr")]
        public async Task<IActionResult> UpdateMarkerOcr(string markerId, [FromBody] OcrUpdateDto dto)
        {
            if (string.IsNullOrWhiteSpace(markerId))
                return BadRequest(new { error = "Marker ID is required." });

            await _repo.UpdateMarkerOcrAsync(markerId, dto.OcrExtractedText ?? string.Empty);
            return Ok(new { markerId, updated = true });
        }

        [HttpDelete("{sessionId}")]
        public async Task<IActionResult> DeleteSession(string sessionId)
        {
            var deleted = await _repo.DeleteSessionAsync(sessionId);
            if (!deleted) return NotFound(new { error = "Lecture session not found." });

            var sessionFolder = Path.Combine(_env.WebRootPath, "uploads", "sessions", sessionId);
            if (Directory.Exists(sessionFolder))
            {
                try { Directory.Delete(sessionFolder, recursive: true); } catch { }
            }

            return Ok(new { sessionId, deleted = true });
        }

        [HttpGet("{sessionId}/export/markdown")]
        public async Task<IActionResult> ExportMarkdown(string sessionId)
        {
            var bundle = await _repo.GetSessionBundleAsync(sessionId);
            if (bundle == null) return NotFound(new { error = "Lecture session not found." });

            var s = bundle.Session;
            var sb = new StringBuilder();
            sb.AppendLine($"# {s.CourseCode}: {(string.IsNullOrWhiteSpace(s.Title) ? "Untitled Lecture" : s.Title)}");
            sb.AppendLine();
            sb.AppendLine($"- **Date:** {s.StartTime:MMMM dd, yyyy}");
            sb.AppendLine($"- **Duration:** {TimeSpan.FromSeconds(s.DurationSeconds):mm\\:ss}");
            sb.AppendLine($"- **Board Snapshots:** {bundle.Markers.Count}");
            sb.AppendLine($"- **Transcript Segments:** {bundle.Transcripts.Count}");
            sb.AppendLine();

            sb.AppendLine("## Whiteboard Snapshots & OCR Notes");
            sb.AppendLine();
            if (bundle.Markers.Count == 0)
            {
                sb.AppendLine("_No whiteboard snapshots recorded._");
            }
            else
            {
                int idx = 1;
                foreach (var m in bundle.Markers)
                {
                    var ts = TimeSpan.FromSeconds(m.TimestampOffset).ToString(@"mm\:ss");
                    sb.AppendLine($"### Board #{idx} — `{ts}`");
                    sb.AppendLine($"- **Image:** `{m.ImagePath}`");
                    sb.AppendLine($"- **Extracted Text (OCR):** {(string.IsNullOrWhiteSpace(m.OcrExtractedText) ? "_Not scanned yet_" : m.OcrExtractedText)}");
                    sb.AppendLine();
                    idx++;
                }
            }

            sb.AppendLine("## Spoken Transcript");
            sb.AppendLine();
            if (bundle.Transcripts.Count == 0)
            {
                sb.AppendLine("_No spoken transcript recorded._");
            }
            else
            {
                foreach (var t in bundle.Transcripts)
                {
                    var ts = TimeSpan.FromSeconds(t.StartOffset).ToString(@"mm\:ss");
                    sb.AppendLine($"- **`[{ts}]`** {t.SegmentText}");
                }
            }

            var safeCode = string.Concat(s.CourseCode.Where(char.IsLetterOrDigit));
            var fileName = $"ClassTrack_{safeCode}_{s.StartTime:yyyyMMdd}.md";
            var bytes = Encoding.UTF8.GetBytes(sb.ToString());
            return File(bytes, "text/markdown; charset=utf-8", fileName);
        }

        [HttpPost("upload")]
        public async Task<IActionResult> UploadSession(
            [FromForm] string sessionId,
            [FromForm] string courseCode,
            [FromForm] string? title,
            [FromForm] int durationSeconds,
            [FromForm] IFormFile audioFile,
            [FromForm] string markersJson,
            [FromForm] string? transcriptsJson,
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

            var jsonOpts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
            var markersMeta = JsonSerializer.Deserialize<List<MarkerUploadDto>>(markersJson ?? "[]", jsonOpts) ?? new();
            var transcriptsMeta = JsonSerializer.Deserialize<List<TranscriptUploadDto>>(transcriptsJson ?? "[]", jsonOpts) ?? new();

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

            var transcriptEntities = transcriptsMeta
                .Where(t => !string.IsNullOrWhiteSpace(t.SegmentText))
                .Select(t => new TranscriptSegment
                {
                    SegmentId = string.IsNullOrWhiteSpace(t.SegmentId) ? Guid.NewGuid().ToString() : t.SegmentId,
                    SessionId = sessionId,
                    StartOffset = Math.Max(0, t.StartOffset),
                    EndOffset = Math.Max(t.StartOffset, t.EndOffset),
                    SegmentText = t.SegmentText.Trim()
                }).ToList();

            var session = new LectureSession
            {
                SessionId = sessionId,
                CourseCode = courseCode.Trim().ToUpperInvariant(),
                Title = string.IsNullOrWhiteSpace(title) ? null : title.Trim(),
                StartTime = DateTime.Now,
                DurationSeconds = Math.Clamp(durationSeconds, 0, 28800),
                AudioFilePath = $"/uploads/sessions/{sessionId}/{audioFileName}"
            };

            await _repo.SaveSessionWithMarkersAsync(session, markerEntities, transcriptEntities);
            return Ok(new { sessionId = session.SessionId, markerCount = markerEntities.Count, transcriptCount = transcriptEntities.Count });
        }

        public class MarkerUploadDto
        {
            public string MarkerId { get; set; } = string.Empty;
            public int TimestampOffset { get; set; }
        }

        public class TranscriptUploadDto
        {
            public string SegmentId { get; set; } = string.Empty;
            public double StartOffset { get; set; }
            public double EndOffset { get; set; }
            public string SegmentText { get; set; } = string.Empty;
        }

        public class OcrUpdateDto
        {
            public string? OcrExtractedText { get; set; }
        }
    }
}