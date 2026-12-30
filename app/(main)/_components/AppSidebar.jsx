"use client";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { SideBarOptions } from "@/services/Constants";
import { Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function AppSidebar() {
  const path = usePathname();

  // "/" is the homepage (same as dashboard); sub-pages keep their menu item highlighted
  const isActive = (optionPath) =>
    path === optionPath ||
    (optionPath === "/dashboard" && path === "/") ||
    (optionPath !== "/dashboard" && path?.startsWith(optionPath + "/"));

  return (
    <Sidebar>
      <SidebarHeader className="flex items-center mt-5">
        <Image
          src={"/logo1.png"}
          priority
          alt="logo"
          width={200}
          height={100}
          className="w-[150px]"
        />
        <Button asChild className="w-full mt-5">
          <Link href="/dashboard/create-interview">
            <Plus /> Create New Interview
          </Link>
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarContent>
            <SidebarMenu>
              {SideBarOptions.map((option, index) => (
                <SidebarMenuItem key={index} className={"p-1"}>
                  <SidebarMenuButton
                    asChild
                    className={`p-5 ${isActive(option.path) ? "bg-blue-50" : ""} `}
                  >
                    <Link href={option.path}>
                      <option.icon
                        className={`${isActive(option.path) ? "text-primary" : ""}`}
                      />
                      <span
                        className={`text-[16px] font-medium ${
                          isActive(option.path) ? "text-primary" : ""
                        }`}
                      >
                        {option.name}
                      </span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter />
    </Sidebar>
  );
}
