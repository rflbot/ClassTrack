using ClassTrack.Web.Data;
using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Web.Controllers
{
    [ApiController]
    [Route("api/sessions")]
    public class SessionsApiController : ControllerBase
    {
        private readonly ClassTrackRepository _repo;

        public SessionsApiController(ClassTrackRepository repo)
        {
            _repo = repo;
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
    }
}