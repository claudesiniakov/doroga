// C# twin of godot-addon/design_kit/design_telemetry.gd: same JSONL schema in user://design_telemetry/,
// read by `design telemetry --project <dir>`. Copy into the project (any folder) and use:
//   DesignTelemetry.FtueStep(3, "first_choice");  DesignTelemetry.Milestone("first_beacon");
//   DesignTelemetry.Death("boss_1", "fire");      DesignTelemetry.EndSession(); // on quit
using Godot;
using Godot.Collections;

public static class DesignTelemetry
{
    public const string Dir = "user://design_telemetry";
    public static bool Enabled = true;

    private static FileAccess _file;
    private static string _session = "";
    private static string _player = "";

    public static void StartSession()
    {
        if (!Enabled) return;
        DirAccess.MakeDirRecursiveAbsolute(Dir);
        _player = PlayerId();
        _session = $"{(long)Time.GetUnixTimeFromSystem()}_{GD.Randi() % 10000:D4}";
        _file = FileAccess.Open($"{Dir}/{_session}.jsonl", FileAccess.ModeFlags.Write);
        Write("session_start", new Dictionary { { "platform", OS.GetName() } });
    }

    public static void EndSession()
    {
        if (_file == null) return;
        Write("session_end", new Dictionary());
        _file.Close();
        _file = null;
    }

    public static void Event(string name, Dictionary props = null)
    {
        if (!Enabled) return;
        if (_file == null) StartSession();
        Write(name, props ?? new Dictionary());
    }

    public static void FtueStep(int index, string step) =>
        Event("ftue_step", new Dictionary { { "index", index }, { "step", step } });

    public static void Milestone(string id) => Event("milestone", new Dictionary { { "id", id } });

    public static void Death(string where, string cause = "") =>
        Event("death", new Dictionary { { "where", where }, { "cause", cause } });

    private static void Write(string name, Dictionary props)
    {
        if (_file == null) return;
        var row = new Dictionary
        {
            { "t", (long)(Time.GetUnixTimeFromSystem() * 1000.0) },
            { "session", _session },
            { "player", _player },
            { "event", name },
            { "props", props },
        };
        _file.StoreLine(Json.Stringify(row));
        _file.Flush();
    }

    private static string PlayerId()
    {
        var path = Dir + "/player_id.txt";
        if (FileAccess.FileExists(path))
        {
            var id = FileAccess.Open(path, FileAccess.ModeFlags.Read).GetAsText().StripEdges();
            if (id != "") return id;
        }
        var newId = GD.Randi().ToString("x8");
        FileAccess.Open(path, FileAccess.ModeFlags.Write).StoreString(newId);
        return newId;
    }
}
