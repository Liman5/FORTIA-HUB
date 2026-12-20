/** Canonical destinations for the open lesson workspace and its public course sheet. */
type CourseReference = { id: string; slug?: string | null };

export function courseDetailHref(course: CourseReference): string {
  const identifier = course.slug?.trim() || course.id;
  return "/course/" + encodeURIComponent(identifier);
}

export function courseLearnHref(course: CourseReference, lessonId?: string | null): string {
  const route = courseDetailHref(course) + "/learn";
  const lesson = lessonId?.trim();
  return lesson ? route + "?" + new URLSearchParams({ lesson }).toString() : route;
}
