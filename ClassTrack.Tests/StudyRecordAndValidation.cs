using System.ComponentModel.DataAnnotations;
using ClassTrack.Models;
using ClassTrack.ViewModels;
using NUnit.Framework;

namespace ClassTrack.Tests
{
    [TestFixture]
    public class StudyRecordAndValidationTests
    {
        private static List<ValidationResult> ValidateModel(object model)
        {
            var results = new List<ValidationResult>();
            var context = new ValidationContext(model);
            Validator.TryValidateObject(model, context, results, validateAllProperties: true);
            return results;
        }

        [Test]
        public void StudyRecord_Polymorphism_ReturnsDistinctRecordTypes()
        {
            // Arrange
            StudyRecord lecture = new Lecture { Title = "Week 1 Intro", UserId = "u1" };
            StudyRecord video = new VideoNote { Title = "Lab Demo", VideoPath = "/clip.webm", UserId = "u1" };

            // Act
            var lectureType = lecture.RecordType;
            var videoType = video.RecordType;

            // Assert
            Assert.That(lectureType, Is.EqualTo("Lecture Audio"));
            Assert.That(videoType, Is.EqualTo("Video Clip"));
        }

        [TestCase(0, "00:00")]
        [TestCase(65, "01:05")]
        [TestCase(3665, "01:01:05")]
        public void GetFormattedDuration_HandlesZeroMinutesAndHoursEdgeCases(int seconds, string expected)
        {
            // Arrange
            var lecture = new Lecture { Title = "Timing Test", DurationSeconds = seconds, UserId = "u1" };

            // Act
            var formatted = lecture.GetFormattedDuration();

            // Assert
            Assert.That(formatted, Is.EqualTo(expected));
        }

        [Test]
        public void CourseViewModel_WithInvalidHexColor_FailsValidation()
        {
            // Arrange
            var vm = new CourseViewModel
            {
                Code = "COMP 019",
                Title = "Applications Development",
                ColorHex = "not-a-color"
            };

            // Act
            var errors = ValidateModel(vm);

            // Assert
            Assert.That(errors, Is.Not.Empty);
            Assert.That(errors.Any(e => e.MemberNames.Contains(nameof(CourseViewModel.ColorHex))), Is.True);
        }

        [Test]
        public void CourseViewModel_WithMissingCode_FailsValidation()
        {
            // Arrange
            var vm = new CourseViewModel
            {
                Code = "",
                Title = "Discrete Structures",
                ColorHex = "#4F46E5"
            };

            // Act
            var errors = ValidateModel(vm);

            // Assert
            Assert.That(errors.Any(e => e.MemberNames.Contains(nameof(CourseViewModel.Code))), Is.True);
        }

        [Test]
        public void SettingsViewModel_WithOutOfRangePlaybackSpeed_FailsValidation()
        {
            // Arrange
            var vm = new SettingsViewModel
            {
                FullName = "Test Student",
                ThemePreference = "dark",
                AccentColor = "#06B6D4",
                DefaultPlaybackSpeed = 3.5 // Exceeds 2.0 max
            };

            // Act
            var errors = ValidateModel(vm);

            // Assert
            Assert.That(errors.Any(e => e.MemberNames.Contains(nameof(SettingsViewModel.DefaultPlaybackSpeed))), Is.True);
        }
    }
}