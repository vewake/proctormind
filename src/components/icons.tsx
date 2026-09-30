/**
 * App icon set — Phosphor Icons (MIT), exposed under the names the codebase uses. Every icon comes from here,
 * so the look (weight, default size) is consistent and the set can be swapped in one place.
 * Uses the SSR build (no React context), so it works in server and client components alike.
 */
import type { ComponentType, SVGProps } from "react";
import {
  AppWindow as PhAppWindow,
  ArrowCounterClockwise as PhArrowCounterClockwise,
  ArrowDown as PhArrowDown,
  ArrowElbowDownLeft as PhArrowElbowDownLeft,
  ArrowLeft as PhArrowLeft,
  ArrowRight as PhArrowRight,
  ArrowsClockwise as PhArrowsClockwise,
  ArrowsInSimple as PhArrowsInSimple,
  ArrowsOutSimple as PhArrowsOutSimple,
  ArrowUp as PhArrowUp,
  ArrowUpRight as PhArrowUpRight,
  Brain as PhBrain,
  Briefcase as PhBriefcase,
  CalendarBlank as PhCalendarBlank,
  Camera as PhCamera,
  CaretDown as PhCaretDown,
  CaretRight as PhCaretRight,
  CaretUp as PhCaretUp,
  ChartLineUp as PhChartLineUp,
  ChatCenteredText as PhChatCenteredText,
  ChatCircleDots as PhChatCircleDots,
  ChatsCircle as PhChatsCircle,
  ChatText as PhChatText,
  Check as PhCheck,
  CheckCircle as PhCheckCircle,
  CircleDashed as PhCircleDashed,
  Clipboard as PhClipboard,
  ClipboardText as PhClipboardText,
  Clock as PhClock,
  CloudSlash as PhCloudSlash,
  Code as PhCode,
  Copy as PhCopy,
  CornersIn as PhCornersIn,
  CornersOut as PhCornersOut,
  Crosshair as PhCrosshair,
  Cube as PhCube,
  DeviceMobile as PhDeviceMobile,
  DotsThree as PhDotsThree,
  Eye as PhEye,
  EyeSlash as PhEyeSlash,
  FileArrowUp as PhFileArrowUp,
  FileCode as PhFileCode,
  FileText as PhFileText,
  Flag as PhFlag,
  FlagCheckered as PhFlagCheckered,
  FolderSimple as PhFolderSimple,
  Gauge as PhGauge,
  GitBranch as PhGitBranch,
  GraduationCap as PhGraduationCap,
  Hash as PhHash,
  Headphones as PhHeadphones,
  IdentificationCard as PhIdentificationCard,
  Image as PhImage,
  Info as PhInfo,
  Keyboard as PhKeyboard,
  Lightbulb as PhLightbulb,
  List as PhList,
  ListBullets as PhListBullets,
  ListChecks as PhListChecks,
  Lock as PhLock,
  LockKey as PhLockKey,
  MagicWand as PhMagicWand,
  MagnifyingGlass as PhMagnifyingGlass,
  Microphone as PhMicrophone,
  MicrophoneSlash as PhMicrophoneSlash,
  Minus as PhMinus,
  Moon as PhMoon,
  NotePencil as PhNotePencil,
  PaperPlaneRight as PhPaperPlaneRight,
  PaperPlaneTilt as PhPaperPlaneTilt,
  PhoneDisconnect as PhPhoneDisconnect,
  Play as PhPlay,
  Plus as PhPlus,
  Printer as PhPrinter,
  Quotes as PhQuotes,
  Robot as PhRobot,
  Scan as PhScan,
  Scroll as PhScroll,
  ShieldCheck as PhShieldCheck,
  ShieldWarning as PhShieldWarning,
  SignOut as PhSignOut,
  SkipForward as PhSkipForward,
  Sparkle as PhSparkle,
  SpeakerHigh as PhSpeakerHigh,
  Square as PhSquare,
  SquaresFour as PhSquaresFour,
  Stop as PhStop,
  Sun as PhSun,
  Target as PhTarget,
  TerminalWindow as PhTerminalWindow,
  Timer as PhTimer,
  Trash as PhTrash,
  TrendUp as PhTrendUp,
  Trophy as PhTrophy,
  User as PhUser,
  UserFocus as PhUserFocus,
  Users as PhUsers,
  VideoCamera as PhVideoCamera,
  VideoCameraSlash as PhVideoCameraSlash,
  Warning as PhWarning,
  WarningCircle as PhWarningCircle,
  Waveform as PhWaveform,
  Wrench as PhWrench,
  X as PhX,
  XCircle as PhXCircle,
  Infinity as PhInfinity,
  SlidersHorizontal as PhSlidersHorizontal,
  ArrowUUpLeft as PhArrowUUpLeft,
  Fire as PhFire,
  Question as PhQuestion,
  Books as PhBooks,
  Function as PhFunction,
  ChartBar as PhChartBar,
  Shuffle as PhShuffle,
  Graph as PhGraph,
  Database as PhDatabase,
  Globe as PhGlobe,
  Cpu as PhCpu,
  Cloud as PhCloud,
  Palette as PhPalette,
  Browser as PhBrowser,
  Atom as PhAtom,
  Stack as PhStack,
  TreeStructure as PhTreeStructure,
  Flask as PhFlask,
  Sigma as PhSigma,
  BracketsCurly as PhBracketsCurly,
  Pause as PhPause,
  Barbell as PhBarbell,
  Lightning as PhLightning,
  GearSix as PhGearSix,
  ArrowsLeftRight as PhArrowsLeftRight,
  ShareNetwork as PhShareNetwork,
  BookmarkSimple as PhBookmarkSimple,
  Tag as PhTag,
  DownloadSimple as PhDownloadSimple,
} from "@phosphor-icons/react/ssr";
import type { IconProps as PhIconProps, IconWeight } from "@phosphor-icons/react";

export type IconProps = PhIconProps & { strokeWidth?: SVGProps<SVGSVGElement>["strokeWidth"] };
/** Any icon component from this module. */
export type IconType = ComponentType<IconProps>;

/** "regular" reads crisp at 14–20px; pass weight="fill" / "duotone" / "bold" per use when needed. */
const DEFAULT_WEIGHT: IconWeight = "regular";

function icon(Ph: ComponentType<PhIconProps>, name: string): IconType {
  const Icon = ({ strokeWidth, ...props }: IconProps) => {
    void strokeWidth; // lucide-era prop: Phosphor controls stroke via `weight`
    return <Ph size={24} weight={DEFAULT_WEIGHT} {...props} />;
  };
  Icon.displayName = name;
  return Icon;
}

export const AppWindow = icon(PhAppWindow, "AppWindow");
export const ArrowDown = icon(PhArrowDown, "ArrowDown");
export const ArrowLeft = icon(PhArrowLeft, "ArrowLeft");
export const ArrowRight = icon(PhArrowRight, "ArrowRight");
export const ArrowUp = icon(PhArrowUp, "ArrowUp");
export const ArrowUpRight = icon(PhArrowUpRight, "ArrowUpRight");
export const AudioLines = icon(PhWaveform, "AudioLines");
export const Bot = icon(PhRobot, "Bot");
export const Box = icon(PhCube, "Box");
export const Brain = icon(PhBrain, "Brain");
export const Briefcase = icon(PhBriefcase, "Briefcase");
export const CalendarDays = icon(PhCalendarBlank, "CalendarDays");
export const Camera = icon(PhCamera, "Camera");
export const ChartLineUp = icon(PhChartLineUp, "ChartLineUp");
export const ChatCenteredText = icon(PhChatCenteredText, "ChatCenteredText");
export const ChatCircleDots = icon(PhChatCircleDots, "ChatCircleDots");
export const Check = icon(PhCheck, "Check");
export const ChevronDown = icon(PhCaretDown, "ChevronDown");
export const ChevronRight = icon(PhCaretRight, "ChevronRight");
export const ChevronUp = icon(PhCaretUp, "ChevronUp");
export const CircleAlert = icon(PhWarningCircle, "CircleAlert");
export const CircleCheck = icon(PhCheckCircle, "CircleCheck");
export const CircleDashed = icon(PhCircleDashed, "CircleDashed");
export const CircleX = icon(PhXCircle, "CircleX");
export const ClipboardCheck = icon(PhClipboardText, "ClipboardCheck");
export const ClipboardList = icon(PhClipboardText, "ClipboardList");
export const ClipboardPaste = icon(PhClipboard, "ClipboardPaste");
export const Clock = icon(PhClock, "Clock");
export const Clock3 = icon(PhClock, "Clock3");
export const CloudOff = icon(PhCloudSlash, "CloudOff");
export const Code2 = icon(PhCode, "Code2");
export const CodeXml = icon(PhCode, "CodeXml");
export const Copy = icon(PhCopy, "Copy");
export const CornerDownLeft = icon(PhArrowElbowDownLeft, "CornerDownLeft");
export const Crosshair = icon(PhCrosshair, "Crosshair");
export const Eye = icon(PhEye, "Eye");
export const EyeOff = icon(PhEyeSlash, "EyeOff");
export const FileCode = icon(PhFileCode, "FileCode");
export const FileText = icon(PhFileText, "FileText");
export const FileUp = icon(PhFileArrowUp, "FileUp");
export const FileUser = icon(PhIdentificationCard, "FileUser");
export const Flag = icon(PhFlag, "Flag");
export const FlagCheckered = icon(PhFlagCheckered, "FlagCheckered");
export const Focus = icon(PhCrosshair, "Focus");
export const FolderGit2 = icon(PhGitBranch, "FolderGit2");
export const FolderSimple = icon(PhFolderSimple, "FolderSimple");
export const Gauge = icon(PhGauge, "Gauge");
export const GraduationCap = icon(PhGraduationCap, "GraduationCap");
export const Hash = icon(PhHash, "Hash");
export const Headphones = icon(PhHeadphones, "Headphones");
export const ImageIcon = icon(PhImage, "ImageIcon");
export const Info = icon(PhInfo, "Info");
export const Keyboard = icon(PhKeyboard, "Keyboard");
export const LayoutDashboard = icon(PhSquaresFour, "LayoutDashboard");
export const LayoutList = icon(PhListBullets, "LayoutList");
export const Lightbulb = icon(PhLightbulb, "Lightbulb");
export const ListChecks = icon(PhListChecks, "ListChecks");
export const Lock = icon(PhLock, "Lock");
export const LockKeyhole = icon(PhLockKey, "LockKeyhole");
export const LogOut = icon(PhSignOut, "LogOut");
export const Maximize = icon(PhCornersOut, "Maximize");
export const Maximize2 = icon(PhArrowsOutSimple, "Maximize2");
export const Menu = icon(PhList, "Menu");
export const MessageSquareQuote = icon(PhQuotes, "MessageSquareQuote");
export const MessageSquareText = icon(PhChatText, "MessageSquareText");
export const MessagesSquare = icon(PhChatsCircle, "MessagesSquare");
export const Mic = icon(PhMicrophone, "Mic");
export const MicOff = icon(PhMicrophoneSlash, "MicOff");
export const Minimize = icon(PhCornersIn, "Minimize");
export const Minimize2 = icon(PhArrowsInSimple, "Minimize2");
export const Minus = icon(PhMinus, "Minus");
export const Moon = icon(PhMoon, "Moon");
export const MoreHorizontal = icon(PhDotsThree, "MoreHorizontal");
export const NotebookPen = icon(PhNotePencil, "NotebookPen");
export const PaperPlaneRight = icon(PhPaperPlaneRight, "PaperPlaneRight");
export const PhoneOff = icon(PhPhoneDisconnect, "PhoneOff");
export const Play = icon(PhPlay, "Play");
export const Plus = icon(PhPlus, "Plus");
export const Printer = icon(PhPrinter, "Printer");
export const Quote = icon(PhQuotes, "Quote");
export const RefreshCw = icon(PhArrowsClockwise, "RefreshCw");
export const RotateCcw = icon(PhArrowCounterClockwise, "RotateCcw");
export const ScanFace = icon(PhUserFocus, "ScanFace");
export const ScanLine = icon(PhScan, "ScanLine");
export const ScrollText = icon(PhScroll, "ScrollText");
export const Search = icon(PhMagnifyingGlass, "Search");
export const Send = icon(PhPaperPlaneTilt, "Send");
export const ShieldCheck = icon(PhShieldCheck, "ShieldCheck");
export const ShieldAlert = icon(PhShieldWarning, "ShieldAlert");
export const SkipForward = icon(PhSkipForward, "SkipForward");
export const Smartphone = icon(PhDeviceMobile, "Smartphone");
export const Sparkles = icon(PhSparkle, "Sparkles");
export const Square = icon(PhSquare, "Square");
export const SquareTerminal = icon(PhTerminalWindow, "SquareTerminal");
export const Stop = icon(PhStop, "Stop");
export const Sun = icon(PhSun, "Sun");
export const Target = icon(PhTarget, "Target");
export const Timer = icon(PhTimer, "Timer");
export const Trash2 = icon(PhTrash, "Trash2");
export const TrendingUp = icon(PhTrendUp, "TrendingUp");
export const TriangleAlert = icon(PhWarning, "TriangleAlert");
export const Trophy = icon(PhTrophy, "Trophy");
export const UserRound = icon(PhUser, "UserRound");
export const Users = icon(PhUsers, "Users");
export const Video = icon(PhVideoCamera, "Video");
export const VideoOff = icon(PhVideoCameraSlash, "VideoOff");
export const Volume2 = icon(PhSpeakerHigh, "Volume2");
export const Wand2 = icon(PhMagicWand, "Wand2");
export const WandSparkles = icon(PhMagicWand, "WandSparkles");
export const Wrench = icon(PhWrench, "Wrench");
export const X = icon(PhX, "X");

// ── added for practice mode / roles (Phosphor names) ──
export const InfinityIcon = icon(PhInfinity, "InfinityIcon");
export const SlidersHorizontal = icon(PhSlidersHorizontal, "SlidersHorizontal");
export const ArrowUUpLeft = icon(PhArrowUUpLeft, "ArrowUUpLeft");
export const Fire = icon(PhFire, "Fire");
export const Question = icon(PhQuestion, "Question");
export const Books = icon(PhBooks, "Books");
export const Function = icon(PhFunction, "Function");
export const ChartBar = icon(PhChartBar, "ChartBar");
export const Shuffle = icon(PhShuffle, "Shuffle");
export const Graph = icon(PhGraph, "Graph");
export const Database = icon(PhDatabase, "Database");
export const Globe = icon(PhGlobe, "Globe");
export const Cpu = icon(PhCpu, "Cpu");
export const Cloud = icon(PhCloud, "Cloud");
export const Palette = icon(PhPalette, "Palette");
export const Browser = icon(PhBrowser, "Browser");
export const Atom = icon(PhAtom, "Atom");
export const Stack = icon(PhStack, "Stack");
export const TreeStructure = icon(PhTreeStructure, "TreeStructure");
export const Flask = icon(PhFlask, "Flask");
export const Sigma = icon(PhSigma, "Sigma");
export const BracketsCurly = icon(PhBracketsCurly, "BracketsCurly");
export const Pause = icon(PhPause, "Pause");
export const Barbell = icon(PhBarbell, "Barbell");
export const Lightning = icon(PhLightning, "Lightning");
export const GearSix = icon(PhGearSix, "GearSix");
export const ArrowsLeftRight = icon(PhArrowsLeftRight, "ArrowsLeftRight");
export const ShareNetwork = icon(PhShareNetwork, "ShareNetwork");

// ── added for saved questions & notes ──
export const BookmarkSimple = icon(PhBookmarkSimple, "BookmarkSimple");
export const TagIcon = icon(PhTag, "TagIcon");

// ── added for account & privacy ──
export const Download = icon(PhDownloadSimple, "Download");
