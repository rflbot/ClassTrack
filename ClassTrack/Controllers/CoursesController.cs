using System.Security.Claims;
using ClassTrack.Models;
using ClassTrack.Repositories;
using ClassTrack.ViewModels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ClassTrack.Controllers
{
    [Authorize]
    public class CoursesController : Controller
    {
        private readonly ICourseRepository _courseRepo;

        // Constructor Injection (Dependency Inversion Principle)
        public CoursesController(ICourseRepository courseRepo)
        {
            _courseRepo = courseRepo;
        }

        private string GetCurrentUserId() =>
            User.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;

        // READ: List all courses for the signed-in user
        [HttpGet]
        public async Task<IActionResult> Index(string? search)
        {
            var userId = GetCurrentUserId();
            var courses = await _courseRepo.GetAllByUserAsync(userId, search);
            ViewData["Search"] = search;
            return View(courses);
        }

        // CREATE (GET)
        [HttpGet]
        public IActionResult Create()
        {
            return View(new CourseViewModel());
        }

        // CREATE (POST)
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Create(CourseViewModel model)
        {
            if (!ModelState.IsValid)
                return View(model);

            var userId = GetCurrentUserId();
            var cleanCode = model.Code.Trim().ToUpperInvariant();

            if (await _courseRepo.CodeExistsAsync(cleanCode, userId))
            {
                ModelState.AddModelError(nameof(model.Code), $"You already have a course with code '{cleanCode}'.");
                return View(model);
            }

            var course = new Course
            {
                Code = cleanCode,
                Title = model.Title.Trim(),
                ColorHex = model.ColorHex.ToUpperInvariant(),
                UserId = userId,
                CreatedAt = DateTime.UtcNow
            };

            await _courseRepo.AddAsync(course);
            TempData["Success"] = $"Course '{course.Code}' created.";
            return RedirectToAction(nameof(Index)); // PRG Pattern
        }

        // UPDATE (GET)
        [HttpGet]
        public async Task<IActionResult> Edit(int id)
        {
            var course = await _courseRepo.GetByIdAsync(id, GetCurrentUserId());
            if (course == null)
                return NotFound();

            var model = new CourseViewModel
            {
                Id = course.Id,
                Code = course.Code,
                Title = course.Title,
                ColorHex = course.ColorHex
            };

            return View(model);
        }

        // UPDATE (POST)
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Edit(int id, CourseViewModel model)
        {
            if (id != model.Id)
                return BadRequest();

            if (!ModelState.IsValid)
                return View(model);

            var userId = GetCurrentUserId();
            var course = await _courseRepo.GetByIdAsync(id, userId);
            if (course == null)
                return NotFound();

            var cleanCode = model.Code.Trim().ToUpperInvariant();
            if (await _courseRepo.CodeExistsAsync(cleanCode, userId, excludeCourseId: id))
            {
                ModelState.AddModelError(nameof(model.Code), $"Another course already uses code '{cleanCode}'.");
                return View(model);
            }

            course.Code = cleanCode;
            course.Title = model.Title.Trim();
            course.ColorHex = model.ColorHex.ToUpperInvariant();

            await _courseRepo.UpdateAsync(course);
            TempData["Success"] = $"Course '{course.Code}' updated.";
            return RedirectToAction(nameof(Index)); // PRG Pattern
        }

        // DELETE (GET Confirmation)
        [HttpGet]
        public async Task<IActionResult> Delete(int id)
        {
            var course = await _courseRepo.GetByIdAsync(id, GetCurrentUserId());
            if (course == null)
                return NotFound();

            return View(course);
        }

        // DELETE (POST Confirmed)
        [HttpPost, ActionName("Delete")]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteConfirmed(int id)
        {
            var course = await _courseRepo.GetByIdAsync(id, GetCurrentUserId());
            if (course == null)
                return NotFound();

            var code = course.Code;
            await _courseRepo.DeleteAsync(course);
            TempData["Success"] = $"Course '{code}' deleted.";
            return RedirectToAction(nameof(Index)); // PRG Pattern
        }
    }
}