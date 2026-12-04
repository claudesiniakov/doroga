// juice_kit: dissolve for CanvasItems. progress 0 = intact, 1 = gone; a glowing edge eats along the noise.
shader_type canvas_item;

uniform sampler2D noise_tex : repeat_enable, filter_linear;
uniform float progress : hint_range(0.0, 1.0) = 0.0;
uniform float edge_width : hint_range(0.0, 0.5) = 0.08;
uniform vec4 edge_color : source_color = vec4(1.0, 0.55, 0.15, 1.0);
uniform float edge_intensity = 1.6;
uniform float noise_scale = 1.0;

void fragment() {
	float n = texture(noise_tex, UV * noise_scale).r;
	float t = progress * (1.0 + edge_width);
	if (n < t - edge_width) {
		COLOR.a = 0.0;
	} else {
		float edge = (1.0 - smoothstep(t - edge_width, t, n)) * step(0.001, progress);
		COLOR.rgb = mix(COLOR.rgb, edge_color.rgb * edge_intensity, edge);
	}
}
