using ClassTrack.Models;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace ClassTrack.Data
{
    public class ApplicationDbContext : IdentityDbContext<ApplicationUser>
    {
        public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
            : base(options)
        {
        }

        public DbSet<Course> Courses => Set<Course>();
        public DbSet<Lecture> Lectures => Set<Lecture>();
        public DbSet<BoardSnapshot> BoardSnapshots => Set<BoardSnapshot>();
        public DbSet<VideoNote> VideoNotes => Set<VideoNote>();

        protected override void OnModelCreating(ModelBuilder builder)
        {
            base.OnModelCreating(builder);

            builder.Entity<Lecture>()
                .HasOne(l => l.Course)
                .WithMany(c => c.Lectures)
                .HasForeignKey(l => l.CourseId)
                .OnDelete(DeleteBehavior.NoAction);

            builder.Entity<VideoNote>()
                .HasOne(v => v.Course)
                .WithMany(c => c.VideoNotes)
                .HasForeignKey(v => v.CourseId)
                .OnDelete(DeleteBehavior.NoAction);

            builder.Entity<BoardSnapshot>()
                .HasOne(s => s.Lecture)
                .WithMany(l => l.Snapshots)
                .HasForeignKey(s => s.LectureId)
                .OnDelete(DeleteBehavior.Cascade);
        }
    }
}