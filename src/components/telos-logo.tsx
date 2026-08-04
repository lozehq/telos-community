import Image from "next/image";
import { cn } from "@/lib/utils";

type TelosLogoProps = {
  size?: number;
  className?: string;
  priority?: boolean;
};

export function TelosLogo({
  size = 28,
  className,
  priority = false,
}: TelosLogoProps) {
  return (
    <Image
      src="/brand/telos-logo.jpeg"
      alt="Telos"
      width={size}
      height={size}
      priority={priority}
      className={cn("rounded-md object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}
