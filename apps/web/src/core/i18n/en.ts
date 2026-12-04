import type { pl } from "./pl";
import { en as worktime } from "../../features/worktime/en";
import { en as contacts } from "../../features/contacts/en";
import { en as notes } from "../../features/notes/en";
import { en as assets } from "../../features/assets/en";
import { en as fields } from "../../features/fields/en";
import { en as fieldwork } from "../../features/fieldwork/en";
import { en as products } from "../../features/products/en";
import { en as records } from "../../features/records/en";
import { en as satellite } from "../../features/satellite/en";
import { en as economics } from "../../features/economics/en";
import { en as stock } from "../../features/stock/en";
import { en as rotation } from "../../features/rotation/en";
import { en as files } from "../../features/files/en";
import { en as notifications } from "../../features/notifications/en";
import { en as team } from "../../features/team/en";
import { en as tickets } from "../../features/tickets/en";
import { en as auth } from "../../features/auth/en";
import { en as settings } from "../../features/settings/en";
import { en as dashboard } from "../../features/dashboard/en";
import { en as search } from "../../features/search/en";

/** English. Plurals: "one|other" chosen from the `n` variable. */
export const en: Record<keyof typeof pl, string> = {
  "app.loadFailed": "Could not load your data. Check your internet connection and try again.",

  "common.add": "Add",
  "common.all": "All",
  "common.back": "Back",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.confirm": "Confirm",
  "common.delete": "Delete",
  "common.done": "Done",
  "common.edit": "Edit",
  "common.loading": "Loading…",
  "common.none": "None",
  "common.nothingFound": "Nothing found",
  "common.remove": "Remove",
  "common.retry": "Try again",
  "common.save": "Save",
  "common.saved": "Saved",
  "common.search": "Search",
  "common.you": "You",

  "nav.assets": "Assets",
  "nav.buildings": "Buildings",
  "nav.contacts": "Contacts",
  "nav.dashboard": "Dashboard",
  "nav.machines": "Machines",
  "nav.main": "Main navigation",
  "nav.more": "More",
  "nav.new": "New",
  "nav.notes": "Notes",
  "nav.notifications": "Notifications",
  "nav.settings": "Settings",
  "nav.skip": "Skip to content",
  "nav.team": "Team",
  "nav.tickets": "Tickets",
  "org.switch": "Switch farm",

  "more.buildings": "Barns, warehouses, garages",
  "more.contacts": "Mechanics, suppliers, the vet",
  "more.notifications": "Assignments, comments, changes",
  "more.settings": "Profile, appearance, farm",
  "more.team": "People and permissions",

  "nofarm.create": "Set up a farm",
  "nofarm.text": "Your account does not belong to any farm right now. Ask for an invitation link or set up your own.",
  "nofarm.title": "No farm",

  "err.already_member": "This person already belongs to the farm.",
  "err.bad_request": "Invalid request.",
  "err.csrf": "Request rejected. Refresh the page and try again.",
  "err.email_taken": "An account with this e-mail already exists. Sign in instead.",
  "err.forbidden": "You do not have permission to do this.",
  "err.invalid_credentials": "Wrong e-mail or password.",
  "err.invalid_reference": "The selected item no longer exists. Refresh and try again.",
  "err.invite_invalid": "This invitation has expired or was already used. Ask for a new link.",
  "err.last_owner": "The farm must keep at least one owner.",
  "err.multi_farm_account": "This account also belongs to another farm – only its owner can change the password.",
  "err.not_found": "Not found.",
  "err.offline": "No internet connection.",
  "err.rate_limited": "Too many attempts. Try again in a minute.",
  "err.server_error": "Something went wrong. Please try again.",
  "err.signup_disabled": "Creating new farms is disabled.",
  "err.too_large": "The file is too large (max 25 MB).",
  "err.unauthorized": "Please sign in again.",
  "err.unsupported_type": "Only photos and PDF files can be added.",
  "err.validation": "Please check the values you entered.",
  "err.wrong_password": "The current password is incorrect.",

  "invalid.email": "This is not a valid e-mail address.",
  "invalid.format": "Invalid format.",
  "invalid.hours": "Enter a number of hours, e.g. 2.5.",
  "invalid.max": "The value cannot be greater than {n}.",
  "invalid.maxItems": "At most {n} items.",
  "invalid.maxLength": "Too long – at most {n} characters.",
  "invalid.min": "The value cannot be less than {n}.",
  "invalid.minLength": "Too short – at least {n} characters.",
  "invalid.number": "Enter a number, e.g. 120.",
  "invalid.required": "This field is required.",
  "invalid.value": "Invalid value.",
  "invalid.year": "Enter a four-digit year (1900–2100), e.g. 2015.",
  "field.name": "Name",

  "nav.worktime": "Work time",
  "more.worktime": "Working hours – day, week, month",
  "quick.hours": "Working hours",
  "quick.hoursHint": "How long you worked today",
  "err.future_date": "Hours cannot be recorded for a day that has not come yet.",
  "err.worktime_locked": "This day is already closed – you can correct the current and previous month yourself. Ask an owner or admin to change it.",

  "quick.absence": "Vacation or sick leave",
  "quick.absenceHint": "Report time off – also in advance",
  "err.no_days": "There is no day to record in this range (only Saturdays and Sundays).",
  "err.too_far_ahead": "Leave can be planned at most a year ahead.",

  "due.inWeek": "In a week",
  "due.overdue": "{n} day overdue|{n} days overdue",
  "due.today": "Today",
  "due.tomorrow": "Tomorrow",
  "time.h": "{n} h",
  "time.justNow": "just now",
  "time.min": "{n} min",

  "dictate.start": "Dictate",
  "dictate.stop": "Stop",

  "quick.building": "Building",
  "quick.buildingHint": "Barn, warehouse, garage…",
  "quick.contact": "Contact",
  "quick.contactHint": "Mechanic, supplier, vet…",
  "quick.machine": "Machine",
  "quick.machineHint": "Tractor, combine, car…",
  "quick.note": "Note",
  "quick.noteHint": "Write or dictate a thought",
  "quick.ticket": "Ticket",
  "quick.ticketHint": "A repair, inspection or job to do",
  "quick.title": "What do you want to add?",

  "contact.call": "Call",
  "contact.email": "E-mail",
  "contact.navigate": "Navigate",
  "contact.sms": "Text",
  "contact.website": "Website",

  "nav.fields": "Fields",
  "more.fields": "Parcels, boundaries, areas",
  "quick.field": "Field",
  "quick.fieldHint": "Parcels and boundaries from Geoportal",
  "err.geoportal_busy": "Too many Geoportal lookups. Try again in a minute.",
  "err.geoportal_unavailable": "Geoportal is not responding. Try again in a moment.",
  "err.parcel_not_found": "No parcel found.",
  "err.too_many_parcels": "The field already has the maximum number of parcels.",
  "invalid.area": "Enter an area in hectares, e.g. 4.25.",
  "nav.crops": "Crops",
  "nav.products": "Products",
  "nav.stock": "Stock",
  "nav.rotation": "Crop rotation",
  "more.rotation": "Each field's crops season by season, planned yield, crop map",
  "more.stock": "What is in store, shortages for planned work",
  "nav.economics": "Economics",
  "more.economics": "Costs, revenue, results of fields and crops",
  "nav.records": "Records",
  "more.records": "Plant protection record, field card, treatment list",
  "err.unit_mismatch": "This unit does not convert to the product's unit (e.g. litres to kilograms).",
  "more.crops": "Seasons, treatments, yields",
  "more.products": "Fertilizers, plant protection, seed",
  "quick.treatment": "Treatment",
  "quick.treatmentHint": "Spraying, fertilizing, sowing – which field and with what",
  "err.crop_in_use": "Treatments or yields are recorded for this crop, so it cannot be deleted. It can be corrected.",
  "err.product_unit_locked": "Treatments, purchases or stock entries already use this product, so its unit cannot change.",
  "err.treatment_done": "This treatment is already done. Refresh the view.",
  "err.treatment_has_ticket": "This treatment already has a ticket.",
  "err.satellite_busy": "The server is processing another satellite image. Try again in a moment.",
  "err.satellite_unavailable": "The satellite image service is not responding. Try again later.",

  // The texts of a feature live in its folder: features/<name>/pl.ts and en.ts.
  ...assets,
  ...auth,
  ...contacts,
  ...dashboard,
  ...fields,
  ...fieldwork,
  ...files,
  ...notes,
  ...notifications,
  ...products,
  ...satellite,
  ...economics,
  ...stock,
  ...rotation,
  ...records,
  ...search,
  ...settings,
  ...team,
  ...tickets,
  ...worktime,
};
