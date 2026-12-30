/** @type {import('next').NextConfig} */
const nextConfig = {
    serverExternalPackages: ["@langchain/langgraph-checkpoint-postgres", "pg"],
    async headers() {
        return [{
            source: "/interview/:path*",
            headers: [
                { key: "Referrer-Policy", value: "no-referrer" },
                { key: "X-Robots-Tag", value: "noindex, nofollow" },
            ],
        }];
    },
    images: {
        remotePatterns: [
            { protocol: "https", hostname: "lh3.googleusercontent.com" },
        ],
    },
};

export default nextConfig;
