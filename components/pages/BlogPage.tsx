"use client";

import { useAppStore } from "@/lib/store/AppStore";
import { useMarketplace } from "@/lib/store/domains/contexts";
import { BlogSystem } from "@/components/BlogSystem";

export function BlogPage() {
  const { blogPosts } = useMarketplace();
  const { platformLoaded } = useAppStore();
  return <BlogSystem posts={blogPosts} loading={!platformLoaded} />;
}
