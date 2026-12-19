import lanIps from "../../../lib/ips";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ips: lanIps(), port: parseInt(process.env.PORT, 10) || 3000 });
}
