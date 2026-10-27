-- The course became lessons: their progress lives here. Null until a lesson-aware browser
-- first writes, converting `read` and `quiz`, which it never writes; dropping this column
-- puts every reader back where they were when they first opened the lessons.
ALTER TABLE "CourseProgress" ADD COLUMN "lessons" JSONB;
