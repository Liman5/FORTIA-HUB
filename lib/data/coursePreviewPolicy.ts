export const COURSE_PREVIEW_MAX_BYTES = 20 * 1024 * 1024;
export const COURSE_PREVIEW_MAX_SECONDS = 30;
export const COURSE_PREVIEW_STAGING = "course-preview-staging";
export const COURSE_PREVIEW_MEDIA = "course-previews";
export const COURSE_PREVIEW_FILENAME = "preview.mp4";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export function validPreviewId(value: string) { return uuid.test(value); }
export function previewMediaKey(courseId: string) {
  return COURSE_PREVIEW_MEDIA + "/" + courseId + "/" + COURSE_PREVIEW_FILENAME;
}
export function previewUploadKey(courseId: string, ticket: string) {
  return COURSE_PREVIEW_STAGING + "/" + courseId + "/" + ticket + ".mp4";
}
export function canShowPublicPreview(course: { isPublished: boolean; moderationStatus: string; center?: { status: string } | null }) {
  return course.isPublished === true && course.moderationStatus === "ok" && (!course.center || course.center.status === "active");
}
