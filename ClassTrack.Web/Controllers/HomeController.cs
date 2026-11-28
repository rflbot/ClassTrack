using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Web.Controllers
{
    public class HomeController : Controller
    {
        public IActionResult Index() => View();

        public IActionResult Capture(string courseCode, string? title)
        {
            ViewBag.CourseCode = string.IsNullOrWhiteSpace(courseCode) ? "CS102" : courseCode.Trim().ToUpperInvariant();
            ViewBag.Title = title ?? "";
            return View();
        }

        public IActionResult Player(string id)
        {
            ViewBag.SessionId = id;
            return View();
        }

        public IActionResult StudyDeck(string id)
        {
            ViewBag.SessionId = id;
            return View();
        }
    }
}