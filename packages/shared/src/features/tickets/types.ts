import type { Priority, TicketStatus } from "./enums";
import { type FileDto } from "../files";
import { type ActivityDto } from "../notifications";

export interface CategoryDto {
  id: string;
  name: string;
  color: string;
}

export interface TicketDto {
  id: string;
  number: number;
  key: string;
  title: string;
  status: TicketStatus;
  priority: Priority;
  categoryId: string | null;
  reporterId: string | null;
  assigneeIds: string[];
  assetIds: string[];
  contactIds: string[];
  dueDate: string | null;
  estimateMinutes: number | null;
  spentMinutes: number;
  labels: string[];
  commentCount: number;
  photoCount: number;
  checklistTotal: number;
  checklistDone: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface ChecklistItemDto {
  id: string;
  text: string;
  done: boolean;
  position: number;
}

export interface CommentDto {
  id: string;
  authorId: string | null;
  body: string;
  createdAt: string;
}

export interface TimeLogDto {
  id: string;
  userId: string | null;
  minutes: number;
  date: string;
  note: string | null;
  createdAt: string;
}

export interface TicketDetailDto extends TicketDto {
  description: string | null;
  checklist: ChecklistItemDto[];
  comments: CommentDto[];
  timeLogs: TimeLogDto[];
  files: FileDto[];
  activity: ActivityDto[];
}

/** A ticket that was just created. */
export interface TicketRefDto {
  id: string;
  key: string;
}
