// juice_kit: hit flash for CanvasItems (Sprite2D, AnimatedSprite2D, TextureRect...). Juice.flash() drives flash_amount.
shader_type canvas_item;

uniform vec4 flash_color : source_color = vec4(1.0);
uniform float flash_amount : hint_range(0.0, 1.0) = 0.0;

void fragment() {
	// COLOR already holds texture * vertex colour * modulate
	COLOR.rgb = mix(COLOR.rgb, flash_color.rgb, clamp(flash_amount * flash_color.a, 0.0, 1.0));
}
