using ClassTrack.Models;

namespace ClassTrack.Repositories
{
    public interface ICourseRepository
    {
        Task<List<Course>> GetAllByUserAsync(string userId, string? searchTerm = null);
        Task<Course?> GetByIdAsync(int id, string userId);
        Task<bool> CodeExistsAsync(string code, string userId, int? excludeCourseId = null);
        Task AddAsync(Course course);
        Task UpdateAsync(Course course);
        Task DeleteAsync(Course course);
    }
}