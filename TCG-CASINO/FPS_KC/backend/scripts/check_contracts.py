"""Validate OpenAPI, JSON Schema and the integration examples (no server needed)."""

import json
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator, FormatChecker
from openapi_spec_validator import validate


def main() -> None:
    contracts = Path(__file__).resolve().parents[2] / "contracts"
    api = yaml.safe_load((contracts / "openapi.yaml").read_text(encoding="utf-8"))
    validate(api)
    for schema_name, examples_name in [("websocket.schema.json", "examples.json"), ("websocket.v2.schema.json", "examples-v2.json")]:
        schema = json.loads((contracts / schema_name).read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema, format_checker=FormatChecker())
        examples = json.loads((contracts / examples_name).read_text(encoding="utf-8"))
        for example in examples:
            validator.validate(example)
        print(f"{schema_name} and {len(examples)} examples: OK")
    print("OpenAPI 3.1: OK")


if __name__ == "__main__":
    main()
