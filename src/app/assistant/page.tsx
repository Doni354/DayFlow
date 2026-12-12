import { redirect } from "next/navigation";

export default async function AssistantRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string }>;
}) {
  const params = await searchParams;
  if (params.prompt) {
    redirect(`/?prompt=${encodeURIComponent(params.prompt)}`);
  }
  redirect("/");
}
