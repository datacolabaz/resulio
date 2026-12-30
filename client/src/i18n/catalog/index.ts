import { admin } from "./admin";
import { app } from "./app";
import { builder } from "./builder";
import { coach } from "./coach";
import { common } from "./common";
import { connector } from "./connector";
import { format } from "./format";
import { growth } from "./growth";
import { lessons } from "./lessons";
import { materials } from "./materials";
import { organization } from "./organization";
import { publishPlain } from "./publishPlain";
import { questionBank } from "./questionBank";
import { site } from "./site";
import { student } from "./student";
import { syllabus } from "./syllabus";
import { syllabusAnalytics } from "./syllabusAnalytics";
import { syllabusImport } from "./syllabusImport";
import { syllabusLearn } from "./syllabusLearn";
import { syllabusShare } from "./syllabusShare";
import { syllabusUx } from "./syllabusUx";
import { teacher } from "./teacher";
import { teachingCategories } from "./teachingCategories";
import { ui } from "./ui";
import { whatsNew } from "./whatsNew";

/** Every domain catalog; the i18n test checks that no key is defined twice. */
export const domains = { common, format, app, teacher, builder, student, admin, teachingCategories, site, syllabus, syllabusLearn, syllabusAnalytics, syllabusUx, syllabusImport, syllabusShare, questionBank, publishPlain, materials, growth, coach, connector, whatsNew, lessons, organization, ui } as const;

export const catalog = {
  ...common,
  ...format,
  ...app,
  ...teacher,
  ...builder,
  ...student,
  ...admin,
  ...teachingCategories,
  ...site,
  ...syllabus,
  ...syllabusLearn,
  ...syllabusAnalytics,
  ...syllabusUx,
  ...syllabusImport,
  ...syllabusShare,
  ...questionBank,
  ...publishPlain,
  ...materials,
  ...growth,
  ...coach,
  ...connector,
  ...whatsNew,
  ...lessons,
  ...organization,
  ...ui,
} as const;
