using ClassTrack.Data;
using ClassTrack.Models;
using ClassTrack.Repositories;
using Microsoft.EntityFrameworkCore;
using NUnit.Framework;

namespace ClassTrack.Tests
{
    [TestFixture]
    public class CourseRepositoryTests
    {
        private ApplicationDbContext _context = null!;
        private CourseRepository _repo = null!;

        [SetUp]
        public void SetUp()
        {
            var options = new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase(databaseName: $"ClassTrackTestDb_{Guid.NewGuid()}")
                .Options;

            _context = new ApplicationDbContext(options);
            _repo = new CourseRepository(_context);
        }

        [TearDown]
        public void TearDown()
        {
            _context.Dispose();
        }

        [Test]
        public async Task GetAllByUserAsync_IsolatesCoursesPerUser()
        {
            // Arrange
            await _repo.AddAsync(new Course { Code = "COMP 019", Title = "ADET", UserId = "user-A" });
            await _repo.AddAsync(new Course { Code = "COSC 201", Title = "Logic Design", UserId = "user-B" });

            // Act
            var userACourses = await _repo.GetAllByUserAsync("user-A");

            // Assert
            Assert.That(userACourses, Has.Count.EqualTo(1));
            Assert.That(userACourses[0].Code, Is.EqualTo("COMP 019"));
        }

        [Test]
        public async Task GetAllByUserAsync_WithSearchTerm_FiltersByCodeOrTitle()
        {
            // Arrange
            await _repo.AddAsync(new Course { Code = "COMP 019", Title = "App Dev", UserId = "user-A" });
            await _repo.AddAsync(new Course { Code = "MATH 018", Title = "Linear Algebra", UserId = "user-A" });

            // Act
            var results = await _repo.GetAllByUserAsync("user-A", searchTerm: "algebra");

            // Assert
            Assert.That(results, Has.Count.EqualTo(1));
            Assert.That(results[0].Code, Is.EqualTo("MATH 018"));
        }

        [Test]
        public async Task CodeExistsAsync_IsCaseInsensitiveAndIgnoresExcludedCourseOnEdit()
        {
            // Arrange
            var course = new Course { Code = "COMP 019", Title = "ADET", UserId = "user-A" };
            await _repo.AddAsync(course);

            // Act
            var duplicateForNew = await _repo.CodeExistsAsync("comp 019", "user-A");
            var selfDuringEdit = await _repo.CodeExistsAsync("comp 019", "user-A", excludeCourseId: course.Id);

            // Assert
            Assert.That(duplicateForNew, Is.True);
            Assert.That(selfDuringEdit, Is.False);
        }

        [Test]
        public async Task DeleteAsync_DetachesLinkedLecturesWithoutDeletingThem()
        {
            // Arrange
            var course = new Course { Code = "COSC 201", Title = "Logic Design", UserId = "user-A" };
            await _repo.AddAsync(course);

            var lecture = new Lecture
            {
                Title = "Karnaugh Maps",
                CourseId = course.Id,
                UserId = "user-A"
            };
            _context.Lectures.Add(lecture);
            await _context.SaveChangesAsync();

            // Act
            await _repo.DeleteAsync(course);

            // Assert
            var deletedCourse = await _repo.GetByIdAsync(course.Id, "user-A");
            var preservedLecture = await _context.Lectures.FindAsync(lecture.Id);

            Assert.That(deletedCourse, Is.Null);
            Assert.That(preservedLecture, Is.Not.Null);
            Assert.That(preservedLecture!.CourseId, Is.Null);
        }
    }
}