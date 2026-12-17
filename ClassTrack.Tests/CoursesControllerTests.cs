using System.Security.Claims;
using ClassTrack.Controllers;
using ClassTrack.Models;
using ClassTrack.Repositories;
using ClassTrack.ViewModels;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using NUnit.Framework;

namespace ClassTrack.Tests
{
    [TestFixture]
    public class CoursesControllerTests
    {
        private FakeCourseRepository _fakeRepo = null!;
        private CoursesController _controller = null!;
        private const string TestUserId = "student-123";

        [SetUp]
        public void SetUp()
        {
            _fakeRepo = new FakeCourseRepository();
            _controller = new CoursesController(_fakeRepo);

            var httpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(new[]
                {
                    new Claim(ClaimTypes.NameIdentifier, TestUserId)
                }, "TestAuth"))
            };

            _controller.ControllerContext = new ControllerContext { HttpContext = httpContext };
            _controller.TempData = new TempDataDictionary(httpContext, new FakeTempDataProvider());
        }

        [TearDown]
        public void TearDown()
        {
            _controller.Dispose();
        }

        [Test]
        public async Task Create_ValidCourse_NormalizesCodeAndRedirectsViaPRG()
        {
            // Arrange
            var vm = new CourseViewModel
            {
                Code = "  comp 019  ",
                Title = "Applications Development",
                ColorHex = "#4f46e5"
            };

            // Act
            var result = await _controller.Create(vm);

            // Assert
            Assert.That(result, Is.InstanceOf<RedirectToActionResult>());
            var redirect = (RedirectToActionResult)result;
            Assert.That(redirect.ActionName, Is.EqualTo(nameof(CoursesController.Index)));

            var saved = await _fakeRepo.GetAllByUserAsync(TestUserId);
            Assert.That(saved, Has.Count.EqualTo(1));
            Assert.That(saved[0].Code, Is.EqualTo("COMP 019"));
            Assert.That(saved[0].ColorHex, Is.EqualTo("#4F46E5"));
        }

        [Test]
        public async Task Create_DuplicateCourseCode_ReturnsViewWithModelError()
        {
            // Arrange
            await _fakeRepo.AddAsync(new Course { Code = "COMP 019", Title = "Existing", UserId = TestUserId });
            var duplicateVm = new CourseViewModel
            {
                Code = "comp 019",
                Title = "Duplicate Attempt",
                ColorHex = "#10B981"
            };

            // Act
            var result = await _controller.Create(duplicateVm);

            // Assert
            Assert.That(result, Is.InstanceOf<ViewResult>());
            Assert.That(_controller.ModelState.IsValid, Is.False);
            Assert.That(_controller.ModelState.ContainsKey(nameof(CourseViewModel.Code)), Is.True);
        }

        [Test]
        public async Task Edit_GetCourseOwnedByAnotherUser_ReturnsNotFound()
        {
            // Arrange
            var otherUsersCourse = new Course { Code = "CS 101", Title = "Other User", UserId = "different-user" };
            await _fakeRepo.AddAsync(otherUsersCourse);

            // Act
            var result = await _controller.Edit(otherUsersCourse.Id);

            // Assert
            Assert.That(result, Is.InstanceOf<NotFoundResult>());
        }

        [Test]
        public async Task DeleteConfirmed_OwnedCourse_RemovesRecordAndRedirects()
        {
            // Arrange
            var course = new Course { Code = "DSA 202", Title = "Data Structures", UserId = TestUserId };
            await _fakeRepo.AddAsync(course);

            // Act
            var result = await _controller.DeleteConfirmed(course.Id);

            // Assert
            Assert.That(result, Is.InstanceOf<RedirectToActionResult>());
            var remaining = await _fakeRepo.GetAllByUserAsync(TestUserId);
            Assert.That(remaining, Is.Empty);
        }

        // Lightweight in-memory fake proving Dependency Inversion (ICourseRepository)
        private sealed class FakeCourseRepository : ICourseRepository
        {
            private readonly List<Course> _store = new();
            private int _nextId = 1;

            public Task<List<Course>> GetAllByUserAsync(string userId, string? searchTerm = null)
            {
                var query = _store.Where(c => c.UserId == userId);
                if (!string.IsNullOrWhiteSpace(searchTerm))
                {
                    query = query.Where(c =>
                        c.Code.Contains(searchTerm, StringComparison.OrdinalIgnoreCase) ||
                        c.Title.Contains(searchTerm, StringComparison.OrdinalIgnoreCase));
                }
                return Task.FromResult(query.ToList());
            }

            public Task<Course?> GetByIdAsync(int id, string userId) =>
                Task.FromResult(_store.FirstOrDefault(c => c.Id == id && c.UserId == userId));

            public Task<bool> CodeExistsAsync(string code, string userId, int? excludeCourseId = null) =>
                Task.FromResult(_store.Any(c =>
                    c.UserId == userId &&
                    c.Code.Equals(code.Trim(), StringComparison.OrdinalIgnoreCase) &&
                    (!excludeCourseId.HasValue || c.Id != excludeCourseId.Value)));

            public Task AddAsync(Course course)
            {
                course.Id = _nextId++;
                _store.Add(course);
                return Task.CompletedTask;
            }

            public Task UpdateAsync(Course course) => Task.CompletedTask;

            public Task DeleteAsync(Course course)
            {
                _store.Remove(course);
                return Task.CompletedTask;
            }
        }

        private sealed class FakeTempDataProvider : ITempDataProvider
        {
            public IDictionary<string, object> LoadTempData(HttpContext context) => new Dictionary<string, object>();
            public void SaveTempData(HttpContext context, IDictionary<string, object> values) { }
        }
    }
}