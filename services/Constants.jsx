import {
  BriefcaseBusinessIcon,
  Calendar,
  Code2Icon,
  Component,
  FileSearch,
  LayoutDashboard,
  List,
  Puzzle,
  User2Icon,
} from "lucide-react";

export const SideBarOptions = [
  {
    name: "Dashboard",
    icon: LayoutDashboard,
    path: "/dashboard",
  },
  {
    name: "Resume-Match",
    icon: FileSearch,
    path: "/resume-match",
  },
  {
    name: "Scheduled-Interview",
    icon: Calendar,
    path: "/scheduled-interview",
  },
  {
    name: "All-Interview",
    icon: List,
    path: "/all-interview",
  },
];

export const InterviewType = [
  { title: "Project-Based", icon: BriefcaseBusinessIcon },
  {
    title: "Technical",
    icon: Code2Icon,
  },

  {
    title: "Behavioral",
    icon: User2Icon,
  },

  {
    title: "Experience",
    icon: BriefcaseBusinessIcon,
  },

  {
    title: "Problem Solving",
    icon: Puzzle,
  },

  {
    title: "Leadership",
    icon: Component,
  }
];
