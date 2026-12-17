using System.ComponentModel.DataAnnotations;

namespace ClassTrack.Models
{
    public class Lecture : StudyRecord
    {
        [StringLength(300)]
        public string? AudioPath { get; set; }

        public string? TranscriptText { get; set; }

        public override string RecordType => "Lecture Audio";

        public ICollection<BoardSnapshot> Snapshots { get; set; } = new List<BoardSnapshot>();
    }
}