#!/usr/bin/env python3
"""Import all college profile sheets from an Excel workbook into the chatbot KB."""

import argparse
import gzip
import html
from itertools import chain
import json
import re
from collections import OrderedDict
from pathlib import Path
from urllib.parse import urlsplit

from openpyxl import load_workbook


FIELDS = [
    "CollegeName",
    "StateName",
    "DistrictName",
    "Estd",
    "CollegeTypeName",
    "CoEdStatusName",
    "MinorityStatusName",
    "RecognitionNames",
    "ScholarshipsInfo",
    "PlacementsInfo",
    "FullPublicURL",
    "CourseNames",
    "SpecializationName",
    "CourseDuration",
    "CourseFee",
    "Eligibility",
    "AdmissionProcedure",
]


def plain_text(value):
    if value is None:
        return ""
    text = html.unescape(str(value))
    text = re.sub(r"<(script|style)\b[^>]*>.*?</\1\s*>", " ", text, flags=re.I | re.S)
    text = re.sub(r"<\s*br\s*/?\s*>|</\s*(p|div|li|tr|td|th|h[1-6])\s*>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]*>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    if text.lower() in {"null", "none", "nan"}:
        return ""
    return text


def split_values(value):
    return list(dict.fromkeys(part.strip() for part in plain_text(value).split(",") if part.strip()))


def normalize_url(value):
    url = plain_text(value).rstrip("/")
    return url.lower()


def make_id(name, url, location):
    path_slug = urlsplit(url).path.rstrip("/").split("/")[-1] if url else ""
    source = path_slug or f"{name}-{location}"
    return re.sub(r"[^a-z0-9]+", "-", source.lower()).strip("-")


def row_is_header(row):
    return [plain_text(value) for value in row[: len(FIELDS)]] == FIELDS


def read_workbook(source):
    workbook = load_workbook(source, read_only=True, data_only=True)
    grouped = OrderedDict()
    row_count = 0

    try:
        for sheet in workbook.worksheets:
            rows = sheet.iter_rows(values_only=True)
            first = next(rows, None)
            if first is None:
                continue
            if not row_is_header(first):
                rows = chain([first], rows)

            for values in rows:
                if not values:
                    continue
                row = {field: values[index] if index < len(values) else None for index, field in enumerate(FIELDS)}
                name = plain_text(row["CollegeName"])
                if not name:
                    continue

                state = plain_text(row["StateName"])
                district = plain_text(row["DistrictName"])
                location = ", ".join(part for part in (district, state) if part)
                profile_url = plain_text(row["FullPublicURL"])
                key = normalize_url(profile_url) or f"{name.lower()}|{location.lower()}"
                if key not in grouped:
                    grouped[key] = {
                        "id": make_id(name, profile_url, location),
                        "name": name,
                        "location": location,
                        "state": state,
                        "district": district,
                        "established": plain_text(row["Estd"]) or None,
                        "type": plain_text(row["CollegeTypeName"]),
                        "coEdStatus": plain_text(row["CoEdStatusName"]),
                        "minorityStatus": plain_text(row["MinorityStatusName"]),
                        "recognition": [],
                        "courses": [],
                        "specializations": [],
                        "scholarshipsSummary": "",
                        "placementsSummary": "",
                        "vidyavisionProfileUrl": profile_url,
                        "profilePrograms": [],
                        "_programKeys": set(),
                        "_scholarshipTexts": [],
                        "_placementTexts": [],
                        "sourceSheets": [],
                    }

                college = grouped[key]
                college["state"] = college["state"] or state
                college["district"] = college["district"] or district
                college["established"] = college["established"] or plain_text(row["Estd"]) or None
                college["type"] = college["type"] or plain_text(row["CollegeTypeName"])
                college["coEdStatus"] = college["coEdStatus"] or plain_text(row["CoEdStatusName"])
                college["minorityStatus"] = college["minorityStatus"] or plain_text(row["MinorityStatusName"])
                if sheet.title not in college["sourceSheets"]:
                    college["sourceSheets"].append(sheet.title)
                college["recognition"] = list(dict.fromkeys(
                    college["recognition"] + split_values(row["RecognitionNames"])
                ))
                college["courses"] = list(dict.fromkeys(
                    college["courses"] + split_values(row["CourseNames"])
                ))
                specialization = plain_text(row["SpecializationName"])
                if specialization and specialization.lower() != "null":
                    college["specializations"] = list(dict.fromkeys(
                        college["specializations"] + split_values(specialization)
                    ))

                scholarship = plain_text(row["ScholarshipsInfo"])
                if scholarship and scholarship not in college["_scholarshipTexts"]:
                    college["_scholarshipTexts"].append(scholarship)
                placements = plain_text(row["PlacementsInfo"])
                if placements and placements not in college["_placementTexts"]:
                    college["_placementTexts"].append(placements)

                program = {
                    "course": plain_text(row["CourseNames"]),
                    "specialization": specialization if specialization.lower() != "null" else "",
                    "duration": plain_text(row["CourseDuration"]),
                    "fee": plain_text(row["CourseFee"]),
                    "eligibility": plain_text(row["Eligibility"]),
                    "admissionProcedure": plain_text(row["AdmissionProcedure"]),
                }
                program_key = json.dumps(program, sort_keys=True, ensure_ascii=False)
                if any(program.values()) and program_key not in college["_programKeys"]:
                    college["_programKeys"].add(program_key)
                    college["profilePrograms"].append(program)
                row_count += 1
    finally:
        workbook.close()

    colleges = []
    for college in grouped.values():
        college["scholarshipsSummary"] = "\n".join(college.pop("_scholarshipTexts"))
        college["placementsSummary"] = "\n".join(college.pop("_placementTexts"))
        college.pop("_programKeys")
        colleges.append(college)
    return colleges, row_count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path, help="Path to the source .xlsx workbook")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "knowledge-base" / "college-profile-data.json.gz",
        help="Output JSON path (defaults to the server knowledge base)",
    )
    args = parser.parse_args()

    colleges, row_count = read_workbook(args.workbook)
    source_workbook = load_workbook(args.workbook, read_only=True, data_only=True)
    sheet_count = len(source_workbook.worksheets)
    source_workbook.close()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(args.output, "wt", encoding="utf-8", newline="\n") as output:
        json.dump(colleges, output, ensure_ascii=False, separators=(",", ":"))
        output.write("\n")
    print(f"Imported {row_count} workbook rows from {sheet_count} sheets into {len(colleges)} college profiles: {args.output}")


if __name__ == "__main__":
    main()
