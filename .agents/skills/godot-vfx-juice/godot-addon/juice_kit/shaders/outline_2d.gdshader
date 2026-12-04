// juice_kit: sprite outline from the alpha of the 4 neighbours. Needs transparent padding around the sprite
// (the quad clips anything outside the texture).
shader_type canvas_item;

uniform vec4 outline_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform float width : hint_range(0.0, 8.0) = 1.0;

void fragment() {
	vec2 px = TEXTURE_PIXEL_SIZE * width;
	float n = max(max(texture(TEXTURE, UV + vec2(px.x, 0.0)).a, texture(TEXTURE, UV - vec2(px.x, 0.0)).a),
		max(texture(TEXTURE, UV + vec2(0.0, px.y)).a, texture(TEXTURE, UV - vec2(0.0, px.y)).a));
	vec4 c = COLOR;
	COLOR = mix(vec4(outline_color.rgb, outline_color.a * n), c, c.a);
}
