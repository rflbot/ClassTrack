using System.Diagnostics;
using System.Security.Claims;
using ClassTrack.Models;
using ClassTrack.Repositories;
using ClassTrack.ViewModels;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Controllers
{
    public class HomeController : Controller
    {
        private readonly ICourseRepository _courseRepo;
        private readonly ILectureRepository _lectureRepo;
        private readonly IVideoNoteRepository _videoRepo;
        private readonly UserManager<ApplicationUser> _userManager;

        public HomeController(
            ICourseRepository courseRepo,
            ILectureRepository lectureRepo,
            IVideoNoteRepository videoRepo,
            UserManager<ApplicationUser> userManager)
        {
            _courseRepo = courseRepo;
            _lectureRepo = lectureRepo;
            _videoRepo = videoRepo;
            _userManager = userManager;
        }

        public async Task<IActionResult> Index()
        {
            if (User.Identity?.IsAuthenticated != true)
            {
                return View(model: null);
            }

            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;
            var user = await _userManager.GetUserAsync(User);

            var courses = await _courseRepo.GetAllByUserAsync(userId);
            var lectures = await _lectureRepo.GetAllByUserAsync(userId);
            var videos = await _videoRepo.GetAllByUserAsync(userId);

            // Polymorphism: combine Lecture and VideoNote into one List<StudyRecord>
            var unifiedActivity = new List<StudyRecord>();
            unifiedActivity.AddRange(lectures);
            unifiedActivity.AddRange(videos);

            var model = new DashboardViewModel
            {
                FullName = user?.FullName ?? "Student",
                TotalCourses = courses.Count,
                TotalLectures = lectures.Count,
                TotalVideos = videos.Count,
                TotalSnapshots = lectures.Sum(l => l.Snapshots.Count),
                Courses = courses.Take(6).ToList(),
                RecentActivity = unifiedActivity
                    .OrderByDescending(r => r.IsPinned)
                    .ThenByDescending(r => r.CreatedAt)
                    .Take(8)
                    .ToList()
            };

            return View(model);
        }

        [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
        public IActionResult Error()
        {
            return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
        }
    }
}