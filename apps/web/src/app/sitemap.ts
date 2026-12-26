import type { MetadataRoute } from "next";
import { PLANT_CATEGORIES, PLANT_CATEGORY_SLUGS } from "@agnesflora/constants";
import { fetchPublicPlants, SITE_URL } from "@/lib/api";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    "",
    "/explore",
    "/categories",
    "/families",
    "/collections",
    "/glossary",
    "/quiz",
    "/compare",
    "/notebook",
    "/identify",
    "/botanical-assistant",
    "/campus-map",
    "/search",
    "/about",
    "/privacy",
  ].map((path) => ({
    url: `${SITE_URL}${path}`,
    changeFrequency: path === "" ? "daily" : "weekly",
    priority: path === "" ? 1.0 : 0.7,
  }));

  const categoryRoutes: MetadataRoute.Sitemap = PLANT_CATEGORIES.map((cat) => ({
    url: `${SITE_URL}/categories/${PLANT_CATEGORY_SLUGS[cat]}`,
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  let plantRoutes: MetadataRoute.Sitemap = [];
  try {
    const res = await fetchPublicPlants({ page: 1, page_size: 50 });
    plantRoutes = res.data.map((plant) => ({
      url: `${SITE_URL}/plants/${plant.slug}`,
      changeFrequency: "weekly",
      priority: 0.8,
    }));
  } catch {
    plantRoutes = [];
  }

  return [...staticRoutes, ...categoryRoutes, ...plantRoutes];
}
