import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Freelance Timer KH — Remote work tracker",
    short_name: "Freelancer Timer KH",
    description: "A clear view of your team’s time, projects, and progress.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f2f5f4",
    theme_color: "#f2f5f4",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
