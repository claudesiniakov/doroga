extends Node
## Plays one WAV from frame 0 so Godot's Movie Maker (OGV writer: Theora + Vorbis) records it. The CLI
## then keeps only the Vorbis pages = an .ogg file, without ffmpeg. Needs a window (Movie Maker does
## not run headless). godot --path <worker> --write-movie out.ogv --fixed-fps 50 --quit-after N -- --wav <file>


func _ready() -> void:
	var a := OS.get_cmdline_user_args()
	var path := ""
	for i in a.size():
		if a[i] == "--wav" and i + 1 < a.size():
			path = a[i + 1]
	var s := AudioStreamWAV.load_from_file(path)
	if s == null:
		print("AUDIO ERROR cannot load %s" % path)
		get_tree().quit(1)
		return
	s.loop_mode = AudioStreamWAV.LOOP_DISABLED
	var p := AudioStreamPlayer.new()
	p.stream = s
	add_child(p)
	p.play()
	print("AUDIO ENCODE playing %s %.3f s" % [path.get_file(), s.get_length()])
