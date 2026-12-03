import Image from "next/image";
import Link from "next/link";

interface BrandMarkProps {
  variant?: "light" | "dark";
  href?: string;
}

export function BrandMark({ variant = "light", href = "/#top" }: BrandMarkProps) {
  const isDark = variant === "dark";

  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#246B45] focus-visible:ring-offset-2"
      aria-label="RegistrarDocs AI home"
    >
      <span
        className={`relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 transition-transform group-hover:scale-[1.03] ${
          isDark
            ? "ring-white/25"
            : "ring-[#174D32]/20"
        }`}
      >
        <Image
          src="/images/registrardocs-logo.png"
          alt="RegistrarDocs AI logo"
          width={40}
          height={40}
          priority
          className="h-full w-full object-cover"
        />
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={`font-[family-name:var(--font-plus-jakarta)] text-base font-bold tracking-tight sm:text-lg ${
            isDark ? "text-white" : "text-[#25352B]"
          }`}
        >
          RegistrarDocs <span className={isDark ? "text-[#E6EFE8]" : "text-[#174D32]"}>AI</span>
        </span>
        <span
          className={`mt-0.5 text-[11px] font-medium tracking-wide ${
            isDark ? "text-slate-300" : "text-slate-500"
          }`}
        >
          Document Request Portal
        </span>
      </span>
    </Link>
  );
}
