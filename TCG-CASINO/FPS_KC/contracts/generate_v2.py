"""Build the v2 schema/examples from the stable v1 wire primitives (stdlib only)."""
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def obj(properties, optional=()):
    return {"type": "object", "additionalProperties": False,
            "required": [key for key in properties if key not in optional], "properties": properties}


def ref(name):
    return {"$ref": f"#/$defs/{name}"}


def array(item, maximum=None):
    if maximum is None:
        return {"type": "array", "items": item}
    return {"type": "array", "maxItems": maximum, "items": item}


def nullable(schema):
    return {"anyOf": [schema, {"type": "null"}]}


def generate():
    schema = json.loads((ROOT / "websocket.schema.json").read_text(encoding="utf-8"))
    schema["$id"] = "https://fps.local/contracts/websocket.v2.schema.json"
    schema["title"] = "FPS competitive modes WebSocket protocol v2"

    def version(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == "protocol_version":
                    value[key] = {"const": 2}
                else:
                    version(child)
        elif isinstance(value, list):
            for child in value:
                version(child)

    version(schema)
    defs = schema["$defs"]
    team = {"type": "integer", "minimum": 1, "maximum": 255}
    count = {"type": "integer", "minimum": 0, "maximum": 65535}
    boolean = {"type": "boolean"}
    # Test rooms are created exclusively through the authenticated control API.
    time = nullable(ref("SafeInteger"))
    defs["Direction"] = obj({axis: {"type": "number", "minimum": -1, "maximum": 1} for axis in "xyz"})
    defs["Join"]["properties"]["team_id"] = team
    defs["Fire"] = obj({"protocol_version": {"const": 2}, "type": {"const": "fire"},
                        "shot_sequence": {"type": "integer", "minimum": 1, "maximum": 9007199254740991}, "direction": ref("Direction"),
                        "weapon": {"enum": ["pistol", "ak", "shotgun", "sniper"]},
                        "rarity": {"enum": ["common", "rare", "ultra_rare", "epic", "legendary"]}},
                       optional=("weapon", "rarity"))
    defs["StartMatch"] = obj({"protocol_version": {"const": 2}, "type": {"const": "start_match"}})
    defs["Reload"] = obj({"protocol_version": {"const": 2}, "type": {"const": "reload"}})
    defs["Authenticate"] = obj({"protocol_version": {"const": 2}, "type": {"const": "authenticate"},
                                "ticket": {"type": "string", "pattern": "^[0-9a-f]{64}$"}})
    defs["Authenticated"] = obj({"protocol_version": {"const": 2}, "type": {"const": "authenticated"},
                                 "player_id": ref("Id"), "user_id": ref("Id"),
                                 "display_name": {"type": "string", "minLength": 1, "maxLength": 24}})
    defs["ClientMessage"]["oneOf"] += [ref("Fire"), ref("Reload"), ref("Authenticate"), ref("StartMatch")]
    defs["ServerMessage"]["oneOf"].append(ref("Authenticated"))
    defs["Team"] = obj({"team_id": team, "color": {"enum": ["red", "blue", None]}, "score": count,
                       "player_ids": array(ref("Id")), "alive_count": count})
    defs["Roster"] = obj({"player_id": ref("Id"), "skin_id": {"enum": ["scout", "volt", "bastion", "ronin", "solar", "phantom", "glacier"]}, "team_id": team, "kills": count, "deaths": count,
                         "connected": boolean, "alive": boolean, "respawn_at_ms": time, "reload_ends_at_ms": time,
                         "last_processed_shot_sequence": ref("SafeInteger")})
    defs["Flag"] = obj({"team_id": {"type": "integer", "minimum": 1, "maximum": 2},
                       "status": {"enum": ["at_base", "carried", "dropped"]}, "position": ref("Vector3"),
                       "carrier_id": nullable(ref("Id")), "return_at_ms": time})
    defs["Zone"] = obj({"center": ref("Vector3"), "radius": {"type": "number", "minimum": 0, "maximum": 200},
                       "damage_per_second": {"const": 10}})
    defs["Result"] = obj({"winner_team_id": nullable(team), "reason": {"enum": ["score_limit", "time_limit", "forfeit", "last_team_standing", "mutual_elimination"]}})
    defs["Shot"] = obj({"shooter_id": ref("Id"), "shot_sequence": ref("SafeInteger"), "tick": ref("SafeInteger"),
                       "origin": ref("Vector3"), "direction": ref("Direction"), "hit_player_id": nullable(ref("Id")), "applied_damage": count})
    defs["Game"] = obj({"mode": {"enum": ["capture_the_flag", "red_vs_blue", "battle_royale", "deathmatch"]},
                       "squad_size": {"type": "integer", "minimum": 1, "maximum": 4},
                       "map_id": nullable({"enum": ["epsi-nantes", "nantes-chateau", "depot", "range"]}),
                       "host_player_id": nullable(ref("Id")),
                       "team_count": {"type": "integer", "minimum": 2, "maximum": 255},
                       "phase": {"enum": ["waiting", "countdown", "running", "finished"]},
                       "countdown_ends_at_ms": time, "started_at_ms": time, "ends_at_ms": time,
                       "score_limit": nullable(count), "teams": array(ref("Team"), 255), "roster": array(ref("Roster")),
                       "flags": array(ref("Flag"), 2), "zone": nullable(ref("Zone")), "result": nullable(ref("Result")),
                       "recent_shots": array(ref("Shot"), 64)})
    defs["Snapshot"]["properties"]["players"].pop("maxItems", None)
    defs["Snapshot"]["required"].append("game")
    defs["Snapshot"]["properties"]["game"] = ref("Game")
    defs["Error"]["properties"]["error"]["properties"]["code"]["enum"] += [
        "invalid_team", "team_full", "match_locked", "not_running", "player_eliminated",
        "invalid_shot", "cooldown", "no_ammo", "reloading", "unauthorized", "already_authenticated",
        "https_required", "auth_unavailable", "auth_busy", "database_unavailable", "account_already_joined", "not_host", "not_enough_players"]

    defs["Game"]["properties"]["practice"] = boolean
    defs["Game"]["properties"]["invulnerable"] = boolean
    defs["Game"]["required"] += ["practice", "invulnerable"]
    defs["Error"]["properties"]["error"]["properties"]["code"]["enum"].append("admin_required")
    previous = json.loads((ROOT / "examples.json").read_text(encoding="utf-8"))
    examples = []
    player_id = previous[0]["player_id"]
    for value in previous:
        value = copy.deepcopy(value)
        value["protocol_version"] = 2
        if "snapshot" in value:
            value["snapshot"]["game"] = {
                "mode": "capture_the_flag", "squad_size": 1, "team_count": 2, "phase": "waiting", "map_id": None, "host_player_id": player_id,
                "countdown_ends_at_ms": None, "started_at_ms": None, "ends_at_ms": None, "score_limit": 3,
                "teams": [{"team_id": n, "color": color, "score": 0, "player_ids": [player_id] if n == 1 else [], "alive_count": 1 if n == 1 else 0} for n, color in [(1, "red"), (2, "blue")]],
                "roster": [{"player_id": player_id, "skin_id": "scout", "team_id": 1, "kills": 0, "deaths": 0, "connected": True,
                            "alive": True, "respawn_at_ms": None, "reload_ends_at_ms": None, "last_processed_shot_sequence": 0}],
                "flags": [{"team_id": n, "status": "at_base", "position": {"x": x, "y": 0, "z": 0}, "carrier_id": None, "return_at_ms": None} for n, x in [(1, -35), (2, 35)]],
                "zone": None, "result": None, "recent_shots": []}
        if "snapshot" in value:
            value["snapshot"]["game"].update(practice=False, invulnerable=False)
        examples.append(value)
    examples += [{"protocol_version": 2, "type": "fire", "shot_sequence": 1, "direction": {"x": 1, "y": 0, "z": 0}},
                 {"protocol_version": 2, "type": "reload"},
                 {"protocol_version": 2, "type": "start_match"},
                 {"protocol_version": 2, "type": "authenticate", "ticket": "a" * 64},
                 {"protocol_version": 2, "type": "authenticated", "player_id": player_id,
                  "user_id": "a63b3c70-7ca5-465a-9201-2ab9b0311234", "display_name": "Player"}]
    return {"websocket.v2.schema.json": schema, "examples-v2.json": examples}


if __name__ == "__main__":
    for name, data in generate().items():
        text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
        path = ROOT / name
        if "--check" in sys.argv:
            if path.read_text(encoding="utf-8") != text:
                raise SystemExit(f"Regenerate {name} using contracts/generate_v2.py")
        else:
            path.write_text(text, encoding="utf-8")
