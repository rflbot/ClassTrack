namespace ClassTrack.Web.Models
{
    public class LectureSession
    {
        public string SessionId { get; set; } = string.Empty;
        public string CourseCode { get; set; } = string.Empty;
        public string? Title { get; set; }
        public DateTime StartTime { get; set; }
        public int DurationSeconds { get; set; }
        public string AudioFilePath { get; set; } = string.Empty;
        public int MarkerCount { get; set; }
    }

    public class SessionMarker
    {
        public string MarkerId { get; set; } = string.Empty;
        public string SessionId { get; set; } = string.Empty;
        public int TimestampOffset { get; set; }
        public string ImagePath { get; set; } = string.Empty;
        public string? OcrExtractedText { get; set; }
    }

    public class TranscriptSegment
    {
        public string SegmentId { get; set; } = string.Empty;
        public string SessionId { get; set; } = string.Empty;
        public double StartOffset { get; set; }
        public double EndOffset { get; set; }
        public string SegmentText { get; set; } = string.Empty;
    }

    public class MultimodalSearchResult
    {
        public string ResultType { get; set; } = string.Empty; // "Board" or "Audio"
        public string ItemId { get; set; } = string.Empty;
        public double TimestampOffset { get; set; }
        public string MatchedText { get; set; } = string.Empty;
        public string? ImagePath { get; set; }
    }

    public class SessionBundle
    {
        public LectureSession Session { get; set; } = new();
        public List<SessionMarker> Markers { get; set; } = new();
        public List<TranscriptSegment> Transcripts { get; set; } = new();
    }
}